import { openDatabase } from "@byearlybird/sqlite";
import type { Database } from "@byearlybird/sqlite";
import type { JsonObject } from "./storage";
import type { PushedRecord } from "@byearlybird/starling-protocol/sync";
import * as ids from "@byearlybird/starling-protocol/test-utils";
import { nextVersion } from "@byearlybird/starling-protocol/ids";
import type { MutationID } from "@byearlybird/starling-protocol/ids";
import { encryptRecord, labelRecord, newLabelKey } from "./encryption";
import type { AccountKey } from "./encryption";
import { afterEach } from "vite-plus/test";
import { collection, createDB, s } from "./database";
import type { DB, Infer } from "./database";
import { getEntity, readSyncMeta } from "./state";
import type { EntityValue, Mutation } from "./state";
import { receiveAsPull, recordKey, recordTargets, recordWrites } from "./sync";
import type { DecodedRow, SyncPort } from "./sync";

export const create = (entityID: string, value: JsonObject, collection = "notes"): Mutation => ({
  kind: "create",
  collection,
  entityID,
  value,
});
export const update = (entityID: string, value: JsonObject, collection = "notes"): Mutation => ({
  kind: "update",
  collection,
  entityID,
  value,
});
export const increment = (
  entityID: string,
  value: Record<string, number>,
  collection = "notes",
): Mutation => ({
  kind: "increment",
  collection,
  entityID,
  value,
});
export const remove = (entityID: string, collection = "notes"): Mutation => ({
  kind: "delete",
  collection,
  entityID,
});

/** A subscriber that calls back only for commits that change `collection`. */
export const on =
  (collection: string, callback: () => unknown) => (changed: ReadonlySet<string>) => {
    if (changed.has(collection)) callback();
  };

/** Labels for records that `receive` and `acknowledge` write; they never reach a relay. */
const localLabelKey = await newLabelKey();
export const localLabel = (collection: string, entityID: string) =>
  labelRecord(localLabelKey, collection, entityID);

/**
 * Applies mutations as another device's writes, each its own push: the record's whole value,
 * replayed over its confirmed one, at the next version. A mutation that leaves its record unknown
 * writes nothing. Returns false once a pull would not apply.
 */
export async function receive(db: SyncPort, ...mutations: Mutation[]): Promise<boolean> {
  for (const mutation of mutations)
    if (!(await receiveAsPull(db, localLabelKey, mutation))) return false;
  return true;
}

/**
 * Applies a pull that confirms this device's transactions up to `mutationID`, as the relay would
 * once it applied their push: their records' values, at the next versions.
 */
export async function acknowledge(db: SyncPort, mutationID: MutationID): Promise<boolean> {
  const pending = (await db.readPendingTransactions(Number.MAX_SAFE_INTEGER)).filter(
    (transaction) => transaction.mutationID <= mutationID,
  );
  const targets = await recordTargets(pending, localLabelKey);
  const { records } = await db.readConfirmed(targets);
  const { cursor: from } = await db.getSyncPosition();
  let cursor = from;
  const rows: DecodedRow[] = [];
  for (const write of recordWrites(pending, (collection, entityID) =>
    records.get(recordKey(collection, entityID))!,
  )) {
    if (write.kind === "check") continue;
    cursor = nextVersion(cursor);
    const { collection, entityID, value } = write;
    const label = await localLabel(collection, entityID);
    rows.push({ kind: "record", label, version: cursor, collection, entityID, value });
  }
  return db.applyPull({ from, cursor, acknowledged: mutationID, rows });
}

/** Everything a client shows, for comparing clients after they converge. */
export async function readState(db: TestDB) {
  return { notes: await db.query("notes"), tasks: await db.query("tasks") };
}

export const noteSchema = s.object({
  id: s.string(),
  title: s.string(),
  done: s.optional(s.boolean()),
  score: s.optional(s.number()),
  status: s.optional(s.nullable(s.string())),
  tags: s.optional(s.array(s.string())),
  object: s.optional(s.json()),
});
export const taskSchema = s.object({ id: s.string(), title: s.string() });
export type Note = Infer<typeof noteSchema>;
export type Task = Infer<typeof taskSchema>;
export type TestDB = DB<ReturnType<typeof testCollections>>;

/** `sharedName` names the storage when several handles open it, as tabs share a SQLite file. */
export type TestDBOptions = { epoch?: number; sharedName?: string };
export const testCollections = () => ({
  notes: collection({ schema: noteSchema, key: "id" }),
  tasks: collection({ schema: taskSchema, key: "id" }),
});
/** Opens the test schema on `storage`, closing it after the test. */
export function openTestDB(storage: Database, options: TestDBOptions = {}): TestDB {
  const db = createDB({ storage, ...options, collections: testCollections() });
  cleanups.push(() => db.close());
  return db;
}
const cleanups: (() => Promise<void>)[] = [];
const databases = new Map<string, Database>();
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  for (const database of databases.values()) await database.close();
  databases.clear();
});

/**
 * A handle on the in-memory database called `name`, opened on first use. Closing a handle leaves
 * the database open, so another handle reopens its data, as a file reopens by name; each closes
 * after the test.
 */
export async function openStorage(name: string = crypto.randomUUID()): Promise<Database> {
  let database = databases.get(name);
  if (!database) {
    database = await openDatabase(":memory:");
    databases.set(name, database);
  }
  return { ...database, close: async () => {} };
}
/** A database on fresh storage, whose handles announce changes to each other under its name. */
export async function testDB(options: TestDBOptions = {}) {
  const name = `test-${crypto.randomUUID()}`;
  const storage = await openStorage(name);
  return { name, storage, db: openTestDB(storage, { sharedName: name, ...options }) };
}
/** Another handle on the database `testDB` named `name`, as another tab opens it. */
export async function reopenDB(name: string, options: TestDBOptions = {}) {
  return openTestDB(await openStorage(name), { sharedName: name, ...options });
}

/** Reads the engine's tables, for tests that check what a write left behind. */
export function inspectStorage(storage: Database) {
  const count = async (table: string) =>
    (await storage.exec(`SELECT count(*) AS count FROM ${table}`))[0]!.count as number;
  return {
    getMeta: () => storage.transaction(readSyncMeta),
    getEntity: (
      entityID: string,
      collection = "notes",
    ): Promise<{ value: EntityValue; confirmed: EntityValue | false }> =>
      storage.transaction((tx) => getEntity(tx, collection, entityID)),
    /** Live and deleted entities. */
    countEntities: async () => (await count("records")) + (await count("deleted")),
    countPending: () => count("outbox"),
    /** Every table's rows, in a fixed order. */
    dump: () =>
      storage.transaction(async (tx) => ({
        records: await tx.exec("SELECT * FROM records ORDER BY collection, id"),
        deleted: await tx.exec("SELECT * FROM deleted ORDER BY collection, id"),
        confirmed: await tx.exec("SELECT * FROM confirmed ORDER BY collection, id"),
        outbox: await tx.exec("SELECT * FROM outbox ORDER BY mutation_id"),
        versions: await tx.exec("SELECT * FROM versions ORDER BY label"),
        meta: await tx.exec("SELECT * FROM meta ORDER BY key"),
      })),
  };
}

/** An account key for tests, made without a passphrase. */
export async function testAccountKey(): Promise<AccountKey> {
  return {
    keyID: ids.keyID(crypto.randomUUID()),
    key: await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, [
      "encrypt",
      "decrypt",
    ]),
    labelKey: await newLabelKey(),
  };
}

/**
 * A record write from another device, encrypted as `deviceID` would push it to `spaceID`; `text`
 * is its payload before encryption, and `base` the version it writes over.
 */
export async function sealed(
  key: AccountKey,
  place: {
    spaceID: string;
    deviceID: string;
    mutationID: number;
    epoch?: number;
    collection: string;
    entityID: string;
    base?: number;
  },
  text: string,
): Promise<PushedRecord> {
  const label = await labelRecord(key.labelKey, place.collection, place.entityID);
  const context = {
    spaceID: ids.spaceID(place.spaceID),
    label,
    deviceID: ids.deviceID(place.deviceID),
    mutationID: ids.mutationID(place.mutationID),
    epoch: ids.epoch(place.epoch ?? 1),
  };
  return {
    kind: "write",
    label,
    base: ids.version(place.base ?? 0),
    ...(await encryptRecord(key, text, context)),
  };
}

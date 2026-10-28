import type { JsonObject, StorageAdapter } from "./storage";
import type { MutationEnvelope } from "@byearlybird/starling-protocol/sync";
import * as ids from "@byearlybird/starling-protocol/test-utils";
import { encryptPayload } from "./encryption";
import type { AccountKey } from "./encryption";
import "fake-indexeddb/auto";
import { afterEach } from "vite-plus/test";
import { collection, createDB, s } from "./database";
import type { DB, IndexDeclaration, Infer } from "./database";
import { createIndexedDBStorage } from "./storage-indexeddb";
import { createMemoryStorage } from "./storage-memory";
import { getEntity, readSyncMeta, scanAll } from "./state";
import type { EntityValue, Mutation } from "./state";
import type { SyncPort } from "./sync";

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

/** Applies mutations as the next entries of the server log, each its own transaction, as if another device made them. */
export function receive(db: SyncPort, ...mutations: (Mutation | undefined)[]): Promise<boolean> {
  return receiveTransactions(db, ...mutations.map((mutation) => mutation && [mutation]));
}
/** Applies transactions as the next entries of the server log; undefined stands for an invalid one. */
async function receiveTransactions(
  db: SyncPort,
  ...transactions: (Mutation[] | undefined)[]
): Promise<boolean> {
  const { cursor } = await db.getSyncPosition();
  return db.applyPull({
    from: cursor,
    cursor: ids.seq(cursor + transactions.length),
    transactions: transactions.map((mutations) =>
      mutations ? { kind: "mutations", mutations } : { kind: "invalid" },
    ),
  });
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

/** Per-collection indexes and upgrades, keyed by collection, for the test schema. */
export type TestDBOptions = {
  epoch?: number;
  indexes?: {
    notes?: readonly IndexDeclaration<Note>[];
    tasks?: readonly IndexDeclaration<Task>[];
  };
  upgrade?: { notes?: (stored: JsonObject) => Note; tasks?: (stored: JsonObject) => Task };
};
export const testCollections = ({ indexes = {}, upgrade = {} }: TestDBOptions = {}) => ({
  notes: collection({
    schema: noteSchema,
    key: "id",
    indexes: indexes.notes,
    upgrade: upgrade.notes,
  }),
  tasks: collection({
    schema: taskSchema,
    key: "id",
    indexes: indexes.tasks,
    upgrade: upgrade.tasks,
  }),
});
/** Opens the test schema on `storage`, closing it after the test. */
export function openTestDB(storage: StorageAdapter, options: TestDBOptions = {}): TestDB {
  const db = createDB({ storage, epoch: options.epoch, collections: testCollections(options) });
  cleanups.push(() => db.close());
  return db;
}
export const backends = ["indexeddb", "memory"] as const;
export type Backend = (typeof backends)[number];
const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

export async function openStorage(backend: Backend, name: string): Promise<StorageAdapter> {
  if (backend === "indexeddb") return createIndexedDBStorage({ name });
  return createMemoryStorage();
}
export async function testDB(backend: Backend = "indexeddb", options: TestDBOptions = {}) {
  const name = `test-${crypto.randomUUID()}`;
  const storage = await openStorage(backend, name);
  return { name, storage, db: openTestDB(storage, options) };
}
export async function reopenDB(backend: Backend, name: string, options: TestDBOptions = {}) {
  return openTestDB(await openStorage(backend, name), options);
}

/** Test inspection uses the public adapter, never a backend-specific schema. */
export function inspectStorage(storage: StorageAdapter) {
  const all = () => storage.read((tx) => Array.fromAsync(scanAll(tx, [])));
  const count = async (prefix: string) =>
    (await all()).filter(({ key }) => key[0] === prefix).length;
  return {
    getMeta: () => storage.read(readSyncMeta),
    getEntity: (
      entityID: string,
      collection = "notes",
    ): Promise<{ value: EntityValue; confirmed: EntityValue | false }> =>
      storage.read((tx) => getEntity(tx, collection, entityID)),
    /** Live and deleted entities. */
    countEntities: async () => (await count("live")) + (await count("deleted")),
    countPending: () => count("outbox"),
    dump: all,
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
  };
}

/** A transaction from another device, encrypted as `deviceID` would send it to `spaceID`; `text` is its payload before encryption. */
export async function sealed(
  key: AccountKey,
  place: { spaceID: string; deviceID: string; mutationID: number; epoch?: number },
  text: string,
): Promise<MutationEnvelope> {
  const context = {
    spaceID: ids.spaceID(place.spaceID),
    deviceID: ids.deviceID(place.deviceID),
    mutationID: ids.mutationID(place.mutationID),
    epoch: ids.epoch(place.epoch ?? 1),
  };
  return {
    mutationID: context.mutationID,
    epoch: context.epoch,
    ...(await encryptPayload(key, text, context)),
  };
}

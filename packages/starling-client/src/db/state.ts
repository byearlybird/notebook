import { absurd, Err, isRecord, Ok } from "@studio/utils";
import type { ParseError, Result } from "@studio/utils";
import { parseMutationID } from "@byearlybird/starling-protocol/ids";
import type { DeviceID, Epoch, MutationID, Seq, SpaceID } from "@byearlybird/starling-protocol/ids";
import type { Row, SqlValue, Transaction } from "@byearlybird/sqlite";
import type { Sql } from "./sql";
import { canonicalJSON } from "./storage";
import type { JsonObject } from "./storage";

/** An entity's state: a live document, null once deleted, undefined when unknown. */
export type EntityValue = JsonObject | null | undefined;
/**
 * A local edit to one record. Updates carry only the fields they set, and the
 * fields they remove in `unset`. Clients apply mutations in server order, so
 * every client reaches the same state.
 */
export type Mutation =
  | {
      readonly kind: "create";
      readonly collection: string;
      readonly entityID: string;
      readonly value: JsonObject;
    }
  | {
      readonly kind: "update";
      readonly collection: string;
      readonly entityID: string;
      readonly value: JsonObject;
      readonly unset?: string[];
    }
  | { readonly kind: "delete"; readonly collection: string; readonly entityID: string }
  | {
      readonly kind: "increment";
      readonly collection: string;
      readonly entityID: string;
      /** What to add to each field: finite numbers, negative to subtract */
      readonly value: Readonly<Record<string, number>>;
    };
/** One record's mutations, in order; a group is made from its first mutation, so it is never empty. */
export type MutationGroup = [Mutation, ...Mutation[]];
/**
 * One local transaction's mutations, waiting for the server. They travel and
 * apply together. `epoch` is the schema epoch of the client that made it.
 */
export type PendingTransaction = { mutationID: MutationID; mutations: Mutation[]; epoch: Epoch };

/**
 * Whether text is well-formed Unicode, with no lone surrogate. SQLite holds text as UTF-8, which
 * cannot hold a lone surrogate, so IDs and collection names that have one could not be kept as given.
 */
const isWellFormed = (text: string) => !/\p{Cs}/u.test(text);

/** Record IDs come from callers, so they are checked where they enter the engine. */
export function validateEntityID(entityID: string): void {
  if (typeof entityID !== "string") throw new TypeError("Record ID must be a string");
  if (!isWellFormed(entityID))
    throw new TypeError("Record ID must be well-formed Unicode, without a lone surrogate");
}

/** Returns a canonical copy, so later caller mutations cannot reach storage. */
export function validateDocument(value: JsonObject): JsonObject {
  if (!isRecord(value)) throw new TypeError("Expected a JSON document");
  return JSON.parse(canonicalJSON(value)) as JsonObject;
}

/** A document from outside: a canonical copy of a JSON object, or why it is not one. */
function parseDocument(value: unknown): Result<JsonObject, ParseError> {
  if (!isRecord(value)) return Err({ kind: "invalid", label: "document" });
  try {
    return Ok(validateDocument(value as JsonObject));
  } catch (error) {
    // Values JSON cannot hold, such as cycles or non-finite numbers.
    if (error instanceof TypeError) return Err({ kind: "invalid", label: "document" });
    throw error;
  }
}

/** Validates untrusted mutation content; fails for a mutation every client must skip. */
export function parseMutation(input: unknown): Result<Mutation, ParseError> {
  if (!isRecord(input)) return Err({ kind: "invalid", label: "mutation" });
  const { kind, collection, entityID, value } = input;
  if (
    typeof collection !== "string" ||
    typeof entityID !== "string" ||
    !isWellFormed(collection) ||
    !isWellFormed(entityID)
  )
    return Err({ kind: "invalid", label: "mutation" });
  if (kind === "delete") return Ok({ kind, collection, entityID });
  if (kind === "increment") return parseIncrement(collection, entityID, value);
  if (kind !== "create" && kind !== "update") return Err({ kind: "invalid", label: "mutation" });
  const document = parseDocument(value);
  if (!document.ok) return document;
  if (kind === "create") return Ok({ kind, collection, entityID, value: document.value });
  const { unset } = input;
  if (unset === undefined) return Ok({ kind, collection, entityID, value: document.value });
  // A field is either set or removed, never both, and is named once.
  if (
    !Array.isArray(unset) ||
    !unset.length ||
    !unset.every((field) => typeof field === "string" && !Object.hasOwn(document.value, field)) ||
    new Set(unset).size !== unset.length
  )
    return Err({ kind: "invalid", label: "unset fields" });
  return Ok({ kind, collection, entityID, value: document.value, unset: [...unset] });
}

/** An increment's amounts: at least one, each a finite number. */
function parseIncrement(
  collection: string,
  entityID: string,
  value: unknown,
): Result<Mutation, ParseError> {
  if (!isRecord(value)) return Err({ kind: "invalid", label: "increment" });
  const amounts = Object.entries(value);
  if (!amounts.length || !amounts.every(([, amount]) => isFiniteNumber(amount)))
    return Err({ kind: "invalid", label: "increment" });
  return Ok({
    kind: "increment",
    collection,
    entityID,
    value: Object.fromEntries(amounts) as Record<string, number>,
  });
}

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

/**
 * The deterministic merge rule. Creation only applies to unknown IDs, updates
 * merge their fields into a live record, increments add to its fields, and
 * deletion is permanent.
 */
export function applyMutation(current: EntityValue, mutation: Mutation): EntityValue {
  switch (mutation.kind) {
    case "delete":
      return null;
    case "create":
      return current === undefined ? mutation.value : current;
    case "update": {
      if (!current) return current;
      const next = { ...current, ...mutation.value };
      for (const field of mutation.unset ?? []) delete next[field];
      return next;
    }
    case "increment": {
      if (!current) return current;
      const next = { ...current };
      for (const [field, amount] of Object.entries(mutation.value)) {
        // A missing field counts from zero. One holding anything but a number, as another app
        // version may have written, is left alone, as is a sum too large to hold.
        const base = Object.hasOwn(current, field) ? current[field] : 0;
        const sum = typeof base === "number" ? base + amount : undefined;
        if (sum !== undefined && Number.isFinite(sum)) next[field] = sum;
      }
      return next;
    }
    default:
      return absurd(mutation);
  }
}

/** What one target's row holds: whether it was deleted, its live JSON, and its confirmed JSON if it has one. */
type EntityRow = {
  deleted: SqlValue;
  live: SqlValue;
  hasConfirmed: SqlValue;
  confirmed: SqlValue;
};

/** An entity's visible value, and its confirmed one while pending mutations hold a copy. */
export type StoredEntity = { value: EntityValue; confirmed: EntityValue | false };

// Only this database writes its tables, so these read their JSON as written; a value of another
// shape is corruption, not input.
const document = (json: SqlValue) => JSON.parse(json as string) as JsonObject;

/** Reads the visible value and whether pending mutations hold a confirmed copy. */
export async function getEntity(
  tx: Transaction,
  collection: string,
  entityID: string,
): Promise<StoredEntity> {
  const { value, confirmed } = (await getEntities(tx, [{ collection, entityID }]))[0]!;
  return { value, confirmed };
}

/** Reads several entities in one statement, each beside the target it was read for. */
export async function getEntities<T extends { collection: string; entityID: string }>(
  tx: Transaction,
  targets: readonly T[],
): Promise<(StoredEntity & { target: T })[]> {
  if (!targets.length) return [];
  // The targets travel as one JSON parameter, however many there are.
  const rows = await tx.exec(
    `SELECT deleted.id IS NOT NULL AS deleted, records.value AS live,
       confirmed.id IS NOT NULL AS hasConfirmed, confirmed.value AS confirmed
     FROM json_each(?) AS target
     LEFT JOIN deleted ON deleted.collection = target.value ->> 0 AND deleted.id = target.value ->> 1
     LEFT JOIN records ON records.collection = target.value ->> 0 AND records.id = target.value ->> 1
     LEFT JOIN confirmed ON confirmed.collection = target.value ->> 0 AND confirmed.id = target.value ->> 1
     ORDER BY target.key`,
    [JSON.stringify(targets.map(({ collection, entityID }) => [collection, entityID]))],
  );
  return (rows as EntityRow[]).map((row, i) => ({
    target: targets[i]!,
    value: row.deleted ? null : row.live === null ? undefined : document(row.live),
    confirmed: row.hasConfirmed ? confirmedValue(row.confirmed) : false,
  }));
}

/** `confirmed.value`: SQL NULL while the confirmed value is unknown, `'null'` once deleted. */
const confirmedValue = (json: SqlValue): EntityValue =>
  json === null ? undefined : (JSON.parse(json as string) as JsonObject | null);

export async function getLive(
  tx: Transaction,
  collection: string,
  entityID: string,
): Promise<JsonObject | undefined> {
  const [row] = await tx.exec("SELECT value FROM records WHERE collection = ? AND id = ?", [
    collection,
    entityID,
  ]);
  return row && document(row.value!);
}

/** Runs statements in order. */
export async function execAll(tx: Transaction, statements: readonly Sql[]): Promise<void> {
  for (const { sql, params } of statements) await tx.exec(sql, params);
}

/** The statements that replace the visible value. Deleted entities keep only a marker. */
export function entityChanges(
  collection: string,
  entityID: string,
  current: EntityValue,
  next: EntityValue,
): Sql[] {
  if (current !== undefined && next === undefined)
    throw new Error("Entities cannot become unknown");
  const params = [collection, entityID];
  if (next === null) {
    const statements: Sql[] = [];
    if (current)
      statements.push({ sql: "DELETE FROM records WHERE collection = ? AND id = ?", params });
    if (current !== null) statements.push({ sql: "INSERT INTO deleted VALUES (?, ?)", params });
    return statements;
  }
  if (!next) return [];
  return [
    {
      sql: "INSERT OR REPLACE INTO records VALUES (?, ?, ?)",
      params: [...params, canonicalJSON(next)],
    },
  ];
}

/** Keeps an entity's confirmed value while it has pending mutations, for rebasing. */
export const confirmedEntry = (collection: string, entityID: string, value: EntityValue): Sql => ({
  sql: "INSERT OR REPLACE INTO confirmed VALUES (?, ?, ?)",
  params: [collection, entityID, value === undefined ? null : canonicalJSON(value)],
});

/** Drops an entity's confirmed value once none of its mutations are pending. */
export const removeConfirmed = (collection: string, entityID: string): Sql => ({
  sql: "DELETE FROM confirmed WHERE collection = ? AND id = ?",
  params: [collection, entityID],
});

export const sameValue = (left: EntityValue, right: EntityValue) =>
  left === right || (!!left && !!right && canonicalJSON(left) === canonicalJSON(right));

/**
 * `spaceID` is the server space this database syncs with, null until it first
 * syncs; `cursor` is a position in its log.
 */
export type SyncMeta = {
  spaceID: SpaceID | null;
  deviceID: DeviceID;
  nextMutationID: MutationID;
  cursor: Seq;
};
export async function readSyncMeta(tx: Transaction): Promise<SyncMeta> {
  const [row] = await tx.exec("SELECT value FROM meta WHERE key = 'sync'");
  // Written once, when storage is initialized, and only ever replaced by another SyncMeta.
  if (!row) throw new Error("Synchronization metadata not found");
  return JSON.parse(row.value as string) as SyncMeta;
}
export const writeSyncMeta = (meta: SyncMeta): Sql => ({
  sql: "INSERT OR REPLACE INTO meta VALUES ('sync', ?)",
  params: [canonicalJSON(meta)],
});

/** An outbox row: one local transaction's mutations and the epoch that made them. */
export const insertOutbox = (mutationID: MutationID, entry: OutboxEntry): Sql => ({
  sql: "INSERT INTO outbox VALUES (?, ?, ?)",
  params: [mutationID, entry.epoch, JSON.stringify(entry.mutations)],
});
/** An outbox entry, as a transaction holds it. */
export type OutboxEntry = { epoch: Epoch; mutations: Mutation[] };
/** The transaction an outbox row holds. Its mutation ID always parses, so one that does not is a bug. */
export function readOutbox(row: Row): PendingTransaction {
  const mutationID = parseMutationID(row.mutation_id);
  if (!mutationID.ok) throw new Error(`Invalid outbox row: ${String(row.mutation_id)}`);
  return {
    mutationID: mutationID.value,
    epoch: row.epoch as Epoch,
    mutations: JSON.parse(row.mutations as string) as Mutation[],
  };
}

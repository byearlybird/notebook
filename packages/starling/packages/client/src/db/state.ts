import { isRecord } from "@starling/protocol/is-record";
import type { SegmentProgress } from "@starling/protocol/sync";
import {
  parseMutationID,
  type DeviceID,
  type Epoch,
  type MutationID,
  type ParseError,
  type Seq,
  type SpaceID,
} from "@starling/protocol/ids";
import { absurd, Err, Ok, type Result } from "@starling/protocol/result";
import {
  canonicalJSON,
  type Entry,
  type JsonObject,
  type JsonValue,
  type Key,
  type StorageReader,
  type StorageWriter,
} from "./storage";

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
  | { readonly kind: "delete"; readonly collection: string; readonly entityID: string };
/** One record's mutations, in order; a group is made from its first mutation, so it is never empty. */
export type MutationGroup = [Mutation, ...Mutation[]];
/**
 * One local transaction's mutations, waiting for the server. They travel and
 * apply together. `epoch` is the schema epoch of the client that made it.
 */
export type PendingTransaction = { mutationID: MutationID; mutations: Mutation[]; epoch: Epoch };

/** Record IDs come from callers, so they are checked where they enter the engine. */
export function validateEntityID(entityID: string): void {
  if (typeof entityID !== "string") throw new TypeError("Record ID must be a string");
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
  if (typeof collection !== "string" || typeof entityID !== "string")
    return Err({ kind: "invalid", label: "mutation" });
  if (kind === "delete") return Ok({ kind, collection, entityID });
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

/**
 * The deterministic merge rule. Creation only applies to unknown IDs, updates
 * merge their fields into a live record, and deletion is permanent.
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
    default:
      return absurd(mutation);
  }
}

export const READ_BATCH_SIZE = 128;

// Live and deleted records use separate prefixes so collection scans read live
// documents directly, and retained deletions never cost visible reads.
export const liveKey = (collection: string, entityID: string): Key => [
  "live",
  collection,
  entityID,
];
const deletedKey = (collection: string, entityID: string): Key => ["deleted", collection, entityID];
// Storage hands back plain JSON. Only this database writes its keys, so these
// read them as written; a value of another shape is corruption, not input.
/** A live key's value, which is always a document. */
export const liveDocument = (value: JsonValue | undefined) => value as JsonObject | undefined;
/** The entity ID that ends a live key. */
export const entityIDOfLiveKey = (key: Key) => key[2] as string;
/** The server-confirmed value of an entity with pending local mutations. */
export const confirmedKey = (collection: string, entityID: string): Key => [
  "confirmed",
  collection,
  entityID,
];
/** One entry per local transaction, holding its mutations in order and the epoch that made them. */
export const outboxKey = (mutationID: MutationID | 0): Key => ["outbox", mutationID];
/** An outbox entry's value. */
export type OutboxEntry = { epoch: Epoch; mutations: Mutation[] };
/** The transaction an outbox entry holds. Its key's mutation ID always parses, so one that does not is a bug. */
export function readOutbox({ key, value }: Entry): PendingTransaction {
  const mutationID = parseMutationID(key[1]);
  if (!mutationID.ok) throw new Error(`Invalid outbox key: ${JSON.stringify(key)}`);
  const { epoch, mutations } = value as OutboxEntry;
  return { mutationID: mutationID.value, mutations, epoch };
}
type Confirmed = { value?: JsonObject | null };

/** An entity's visible value, and its confirmed one while pending mutations hold a copy. */
export type StoredEntity = { value: EntityValue; confirmed: EntityValue | false };

/** Reads the visible value and whether pending mutations hold a confirmed copy. */
export async function getEntity(
  store: StorageReader,
  collection: string,
  entityID: string,
): Promise<StoredEntity> {
  const { value, confirmed } = (await getEntities(store, [{ collection, entityID }]))[0]!;
  return { value, confirmed };
}

/** Reads several entities in one storage request, each beside the target it was read for. */
export async function getEntities<T extends { collection: string; entityID: string }>(
  store: StorageReader,
  targets: readonly T[],
): Promise<(StoredEntity & { target: T })[]> {
  const values = await store.getMany(
    targets.flatMap(({ collection, entityID }) => [
      deletedKey(collection, entityID),
      liveKey(collection, entityID),
      confirmedKey(collection, entityID),
    ]),
  );
  return targets.map((target, i) => {
    // A deleted key holds `true`, and a confirmed key a Confirmed.
    const [deleted, live, confirmed] = values.slice(i * 3, i * 3 + 3);
    return {
      target,
      value: deleted === undefined ? liveDocument(live) : null,
      confirmed: confirmed === undefined ? false : (confirmed as Confirmed).value,
    };
  });
}

export async function getLive(
  store: StorageReader,
  collection: string,
  entityID: string,
): Promise<JsonObject | undefined> {
  return liveDocument(await store.get(liveKey(collection, entityID)));
}

/** The storage changes that replace the visible value. Deleted entities keep only a marker. */
export function entityChanges(
  collection: string,
  entityID: string,
  current: EntityValue,
  next: EntityValue,
): { puts: Entry[]; removes: Key[] } {
  if (current !== undefined && next === undefined)
    throw new Error("Entities cannot become unknown");
  if (next === null) {
    return {
      puts: current === null ? [] : [{ key: deletedKey(collection, entityID), value: true }],
      removes: current ? [liveKey(collection, entityID)] : [],
    };
  }
  return { puts: next ? [{ key: liveKey(collection, entityID), value: next }] : [], removes: [] };
}

export const confirmedEntry = (
  collection: string,
  entityID: string,
  value: EntityValue,
): Entry => ({
  key: confirmedKey(collection, entityID),
  value: value === undefined ? {} : { value },
});

export const sameValue = (left: EntityValue, right: EntityValue) =>
  left === right || (!!left && !!right && canonicalJSON(left) === canonicalJSON(right));

/**
 * `spaceID` is the server space this database syncs with, null until it first
 * syncs; `cursor` is a position in its log, and `segment` how far it has applied
 * the segment there, when partway through one.
 */
export type SyncMeta = {
  spaceID: SpaceID | null;
  deviceID: DeviceID;
  nextMutationID: MutationID;
  cursor: Seq;
  segment?: SegmentProgress;
};
export const SYNC_META_KEY = ["meta", "sync"] as const;
export async function readSyncMeta(store: StorageReader): Promise<SyncMeta> {
  // Written once, when storage is initialized, and only ever replaced by another SyncMeta.
  const meta = (await store.get(SYNC_META_KEY)) as SyncMeta | undefined;
  if (!meta) throw new Error("Synchronization metadata not found");
  return meta;
}
export function writeSyncMeta(store: StorageWriter, meta: SyncMeta): Promise<void> {
  return store.putMany([{ key: SYNC_META_KEY, value: meta }]);
}

/** Scans every entry under a prefix in key order, one bounded page at a time. */
export async function* scanAll(store: StorageReader, prefix: Key, after?: Key) {
  do {
    const page = await store.scan({ prefix }, { limit: READ_BATCH_SIZE, after });
    yield* page.items;
    after = page.hasMore ? page.items.at(-1)!.key : undefined;
  } while (after);
}

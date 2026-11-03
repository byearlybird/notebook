import { absurd, isRecord } from "@studio/utils";
import type { Database, Transaction as SqlTransaction } from "@byearlybird/sqlite";
import { canonicalJSON, transactionQueue } from "./storage";
import type { JsonObject, JsonValue } from "./storage";
import {
  applyMutation,
  confirmedEntry,
  entityChanges,
  execAll,
  getEntity,
  insertOutbox,
  readSyncMeta,
  validateDocument,
  validateEntityID,
  writeSyncMeta,
} from "./state";
import type { EntityValue, Mutation, PendingTransaction } from "./state";
import {
  readCount,
  readCountBy,
  readEntities,
  readEntity,
  readEntityState,
  readRecord,
} from "./query";
import type {
  CountOptions,
  FieldOfType,
  PageOptions,
  QueryOptions,
  QueryPage,
  QueryScalar,
  RecordState,
} from "./query";
import { SCHEMA } from "./sql";
import {
  applyPull,
  bindSpace,
  initializeSyncState,
  readPendingTransactions,
  readSyncPosition,
} from "./sync";
import type { DecodedPull, SyncPort, SyncPosition } from "./sync";
import { checkPatch, isSchema, SchemaError } from "./schema";
import type { Infer, Input, Schema } from "./schema";
import { watch } from "./watch";
import type { Watchable } from "./watch";
import { MAX_PAYLOAD_BYTES } from "@byearlybird/starling-protocol/sync";
import { FIRST_EPOCH, nextMutationID, parseEpoch } from "@byearlybird/starling-protocol/ids";
import type { Epoch, MutationID, SpaceID } from "@byearlybird/starling-protocol/ids";
import { maxPlaintextBytes } from "./encryption";

const utf8 = new TextEncoder();
/** The largest transaction that still fits the relay's payload limit once encrypted. */
const MAX_TRANSACTION_BYTES = maxPlaintextBytes(MAX_PAYLOAD_BYTES);

/** What a collection holds and how its records are identified. */
export interface CollectionDefinition<
  T extends object = object,
  Key extends string = string,
  In extends object = T,
> {
  /**
   * The record schema, an object or union from `s`. Local writes are checked
   * against it, and inserts filled with its defaults first; pulled
   * changes and reads are not (docs/decisions/schema-validation.md). `In` is
   * what an insert takes.
   */
  readonly schema: Schema<T, In>;
  /** The string field that identifies a record. Records cannot change it. */
  readonly key: Key;
}

/** Declares a collection; its record type comes from `schema`, such as `s.object({ id: s.string() })`. */
export function collection<
  S extends Schema<object, object>,
  Key extends FieldOfType<Infer<S>, string>,
>(definition: { schema: S; key: Key }): CollectionDefinition<Infer<S>, Key, Input<S>> {
  if (!isRecord(definition)) throw new TypeError("Collection definition must be an object");
  const { schema, key } = definition;
  if (!isSchema(schema)) throw new TypeError("Collection schema must come from s");
  if (schema.node.kind !== "object" && schema.node.kind !== "union")
    throw new TypeError("Collection schema must be an object or a union of objects");
  if (typeof key !== "string" || !key) throw new TypeError("Collection key must name a field");
  return Object.freeze({
    // S is Schema<Infer<S>, Input<S>> by their definitions, which TypeScript cannot resolve for a generic S.
    schema: schema as unknown as Schema<Infer<S>, Input<S>>,
    key,
  });
}

export type Definitions = { readonly [name: string]: CollectionDefinition<any, any, any> };
type RecordOf<D> = D extends CollectionDefinition<infer T, any, any> ? T : never;
type KeyOf<D> = D extends CollectionDefinition<any, infer Key, any> ? Key : never;
type InputOf<D> = D extends CollectionDefinition<any, any, infer In> ? In : never;
type Name<S> = keyof S & string;

/** Reads from any declared collection, named by string. */
export interface ReadTransaction<S extends Definitions> {
  get<C extends Name<S>>(collection: C, id: string): Promise<RecordOf<S[C]> | undefined>;
  /**
   * Whether an ID holds a live record, was deleted, or is absent, as this device
   * knows it: earlier writes in the transaction and pulled changes included.
   */
  state<C extends Name<S>>(collection: C, id: string): Promise<RecordState<RecordOf<S[C]>>>;
  /** Reads matching records. Without a limit, it allocates every match. */
  query<C extends Name<S>>(
    collection: C,
    options?: QueryOptions<RecordOf<S[C]>>,
  ): Promise<RecordOf<S[C]>[]>;
  /** Reads one page of matching records, continuing from `cursor`; see `QueryCursor`. */
  queryPage<C extends Name<S>>(
    collection: C,
    options: PageOptions<RecordOf<S[C]>>,
  ): Promise<QueryPage<RecordOf<S[C]>>>;
  /** Counts matching records, without reading them. */
  count<C extends Name<S>>(collection: C, options?: CountOptions<RecordOf<S[C]>>): Promise<number>;
  /**
   * Counts matching records by the value of `field`. Records without a single
   * value in it, as another app version may have written, count under
   * `undefined`, so the counts sum to `count`.
   */
  countBy<C extends Name<S>, F extends FieldOfType<RecordOf<S[C]>, QueryScalar>>(
    collection: C,
    field: F,
    options?: CountOptions<RecordOf<S[C]>>,
  ): Promise<Map<RecordOf<S[C]>[F], number>>;
}

/** Reads and writes inside a transaction. */
export interface Transaction<S extends Definitions> extends ReadTransaction<S> {
  /**
   * Adds a record under the ID in its key field, filling its absent defaulted
   * fields before checking and storing it, and resolves to the record as
   * stored, so a defaulted ID can be used next. The ID must be new: deleted IDs cannot be reused.
   */
  insert<C extends Name<S>>(collection: C, record: InputOf<S[C]>): Promise<RecordOf<S[C]>>;
  /** Changes the given fields of an existing record. A field set to undefined is refused, not cleared. */
  update<C extends Name<S>>(
    collection: C,
    id: string,
    patch: Partial<Omit<RecordOf<S[C]>, KeyOf<S[C]>>>,
  ): Promise<void>;
  /**
   * Adds to number fields of an existing record: negative amounts subtract. Unlike an update,
   * concurrent increments on other devices all count; an update to the field sets it, and the
   * increments after it in the server's order add to that. A field the record lacks counts from 0.
   */
  increment<C extends Name<S>>(
    collection: C,
    id: string,
    amounts: Partial<Record<FieldOfType<Omit<RecordOf<S[C]>, KeyOf<S[C]>>, number>, number>>,
  ): Promise<void>;
  /** Deletes a record, if it exists. Deletion is permanent. */
  delete<C extends Name<S>>(collection: C, id: string): Promise<void>;
}

/** A database. Each read or write outside `transaction` and `read` is its own transaction. */
export type DB<S extends Definitions = Definitions> = Transaction<S> & {
  /** Runs reads and writes atomically: all writes commit together, or none do. */
  transaction<Result>(run: (tx: Transaction<S>) => Result | Promise<Result>): Promise<Result>;
  /**
   * Reads any collections from one consistent snapshot. Like `transaction`,
   * `run` may await only reads through `tx`, never timers or other I/O.
   */
  read<Result>(run: (tx: ReadTransaction<S>) => Result | Promise<Result>): Promise<Result>;
  /** Calls back after each commit, through any handle on the same storage, with the collections it changed. */
  subscribe: (callback: (collections: ReadonlySet<string>) => void) => () => void;
  close: () => Promise<void>;
  /** The engine's side of sync, for sync clients. Apps use a sync client instead. */
  readonly "~sync": SyncPort;
} & Watchable<ReadTransaction<S>>;

export type DBOptions<S extends Definitions> = {
  /** An open database whose tables are this engine's; it creates them if absent. */
  storage: Database;
  /** Names the storage when other handles, such as other tabs, open it too; see `StorageDescriptor`. */
  sharedName?: string;
  /**
   * The schema's compatibility epoch, 1 by default. Raise it only for a change
   * that clients on an earlier epoch cannot safely keep writing, such as a
   * rename. Once a client syncs at a higher epoch, earlier clients stop
   * syncing until they update; their local reads and writes keep working.
   */
  epoch?: number;
  /** Collections by name. Names beginning with `~` are reserved for the database's own data. */
  collections: S & { readonly [Name in `~${string}`]?: never };
};

/** Opens a database holding the declared collections. */
export function createDB<const S extends Definitions>({
  storage,
  sharedName,
  epoch,
  collections,
}: DBOptions<S>): DB<S> {
  if (!isRecord(collections)) throw new TypeError("Collections must be definitions keyed by name");
  const definitions = new Map<string, CollectionDefinition>();
  for (const [name, definition] of Object.entries(collections)) {
    if (name.startsWith("~"))
      throw new TypeError(`Collection names beginning with ~ are reserved: ${name}`);
    if (!isCollectionDefinition(definition)) {
      throw new TypeError(`Collection must be declared with collection(): ${name}`);
    }
    definitions.set(name, definition);
  }
  const engine = createEngine({ storage, sharedName, epoch, definitions });
  const port: SyncPort = {
    ...(sharedName === undefined ? {} : { sharedName }),
    getSyncPosition: engine.getSyncPosition,
    bindSpace: engine.bindSpace,
    readPendingTransactions: engine.readPendingTransactions,
    applyPull: engine.applyPull,
  };
  const { read, definitionOf } = engine;
  const write = <Out>(run: (tx: UntypedTransaction) => Promise<Out>) => engine.transaction(run);
  const db: UntypedDB = {
    get: engine.get,
    state: engine.state,
    query: engine.query,
    queryPage: engine.queryPage,
    count: engine.count,
    countBy: engine.countBy,
    // Filled, checked and copied at the call, so the caller can change its values while the
    // write waits; the transaction checks the copy again, which fills nothing more.
    insert: async (collection, record) => {
      const { document } = insertDocument(collection, definitionOf(collection), record);
      return write((tx) => tx.insert(collection, document));
    },
    update: async (collection, id, patch) => {
      const copy = patchDocument(collection, definitionOf(collection), patch);
      return write((tx) => tx.update(collection, id, copy));
    },
    increment: async (collection, id, amounts) => {
      const copy = incrementAmounts(collection, definitionOf(collection), amounts);
      return write((tx) => tx.increment(collection, id, copy));
    },
    delete: (collection, id) => write((tx) => tx.delete(collection, id)),
    transaction: (run) => engine.transaction(run),
    read,
    watch: (run, onData, onError) =>
      watch({ read, subscribe: engine.subscribe }, run, onData, onError),
    subscribe: engine.subscribe,
    close: engine.close,
    "~sync": port,
  };
  // The engine handles records as JSON; `S` only types them for the app, which `collection()` checked.
  return db as DB<S>;
}

/** Whether a value came from `collection()`; callers without types can pass anything. */
function isCollectionDefinition(value: unknown): value is CollectionDefinition {
  return isRecord(value) && isSchema(value.schema) && typeof value.key === "string";
}

/**
 * A record to insert, as it will be stored: validated with the schema's
 * `~standard`, which fills its defaulted fields and leaves out fields set to
 * undefined, at any depth, then copied into `document`, so the caller can change what it passed
 * while the write waits. `filled` is the record before that copy, which shares
 * no values with what is stored.
 */
function insertDocument(
  collection: string,
  { schema }: CollectionDefinition,
  record: unknown,
): { filled: JsonObject; document: JsonObject } {
  const result = schema["~standard"].validate(record);
  if (result.issues) throw new SchemaError(collection, result.issues);
  // Checked by validateDocument, which accepts only JSON objects.
  const filled = result.value as JsonObject;
  return { document: validateDocument(filled), filled };
}

/**
 * A patch to apply, checked and copied. A field set to undefined is refused:
 * it could mean unchanged or cleared, and a patch cannot clear a field, so
 * either reading would surprise someone.
 */
function patchDocument(
  collection: string,
  definition: CollectionDefinition,
  patch: object,
): JsonObject {
  checkKeyUnchanged(collection, definition.key, patch);
  const unset = Object.entries(patch).flatMap(([field, value]) =>
    value === undefined ? [field] : [],
  );
  if (unset.length)
    throw new SchemaError(
      collection,
      unset.map((field) => ({
        message: "Expected a value; leave the field out to keep it",
        path: [field],
      })),
    );
  return validateDocument(patch as JsonObject);
}

/** An increment's amounts, checked and copied: finite numbers, never for the key field. */
function incrementAmounts(
  collection: string,
  definition: CollectionDefinition,
  amounts: object,
): Record<string, number> {
  if (!isRecord(amounts)) throw new TypeError("Expected the amounts to add, by field");
  checkKeyUnchanged(collection, definition.key, amounts);
  const copy: Record<string, number> = {};
  for (const [field, amount] of Object.entries(amounts)) {
    if (typeof amount !== "number" || !Number.isFinite(amount))
      throw new TypeError(`An increment must be a finite number: ${collection}.${field}`);
    copy[field] = amount;
  }
  return copy;
}

/** The ID of a record about to be inserted, from its key field. */
function recordID(collection: string, keyField: string, record: object): string {
  if (!isRecord(record)) throw new TypeError("Expected a JSON document");
  const id = Object.hasOwn(record, keyField) ? record[keyField] : undefined;
  if (typeof id !== "string" || !id)
    throw new TypeError(`Record key must be a non-empty string: ${collection}.${keyField}`);
  return id;
}

function checkKeyUnchanged(collection: string, keyField: string, patch: object): void {
  if (patch && typeof patch === "object" && Object.hasOwn(patch, keyField))
    throw new TypeError(`Records cannot change their key: ${collection}.${keyField}`);
}

/** The string-keyed reads a transaction runs, on records as JSON. */
interface EngineReader {
  get(collection: string, key: string): Promise<JsonObject | undefined>;
  state(collection: string, key: string): Promise<RecordState<JsonObject>>;
  query(collection: string, options?: QueryOptions<JsonObject>): Promise<JsonObject[]>;
  queryPage(collection: string, options: PageOptions<JsonObject>): Promise<QueryPage<JsonObject>>;
  count(collection: string, options?: CountOptions<JsonObject>): Promise<number>;
  countBy(
    collection: string,
    field: string,
    options?: CountOptions<JsonObject>,
  ): Promise<Map<JsonValue | undefined, number>>;
}

/** A `Transaction`, before `DB<S>` types its records per collection. */
interface UntypedTransaction extends EngineReader {
  insert(collection: string, record: object): Promise<JsonObject>;
  update(collection: string, id: string, patch: object): Promise<void>;
  increment(collection: string, id: string, amounts: object): Promise<void>;
  delete(collection: string, id: string): Promise<void>;
}

/** A `DB`, before it types its records per collection. */
type UntypedDB = UntypedTransaction & {
  transaction<Result>(run: (tx: UntypedTransaction) => Result | Promise<Result>): Promise<Result>;
  read<Result>(run: (tx: EngineReader) => Result | Promise<Result>): Promise<Result>;
  subscribe: (callback: (collections: ReadonlySet<string>) => void) => () => void;
  close: () => Promise<void>;
  readonly "~sync": SyncPort;
} & Watchable<EngineReader>;

/** Storage, transactions, sync state and notifications, addressed by collection name and entity ID. */
function createEngine({
  storage,
  sharedName,
  epoch: epochOption = FIRST_EPOCH,
  definitions,
}: {
  storage: Database;
  sharedName: string | undefined;
  epoch?: number;
  definitions: ReadonlyMap<string, CollectionDefinition>;
}) {
  // The app's own setting, so an invalid one is a bug in the app.
  const parsedEpoch = parseEpoch(epochOption);
  if (!parsedEpoch.ok) throw new RangeError("Epoch must be a positive safe integer");
  const epoch = parsedEpoch.value;
  const definitionOf = (collection: string): CollectionDefinition => {
    const definition = definitions.get(collection);
    if (!definition) throw new TypeError(`Unknown collection: ${collection}`);
    return definition;
  };
  const keyOf = (collection: string): string => definitionOf(collection).key;
  const ready = storage.transaction(async (tx) => {
    for (const statement of SCHEMA) await tx.exec(statement);
    await initializeSyncState(tx);
  });
  // Failures surface from every operation, which awaits it.
  void ready.catch(() => {});

  const subscribers = new Set<(collections: ReadonlySet<string>) => void>();
  function notifySubscribers(collections: Iterable<string>): void {
    const changed: ReadonlySet<string> = new Set(collections);
    for (const callback of Array.from(subscribers)) {
      // A callback may unsubscribe another listener during notification.
      if (!subscribers.has(callback)) continue;
      try {
        callback(changed);
      } catch (error) {
        console.error("Database subscriber failed", error);
      }
    }
  }

  /** Announces committed changes to other handles on the same storage, such as other tabs. */
  let channel: BroadcastChannel | undefined;
  if (sharedName !== undefined && typeof BroadcastChannel === "function") {
    channel = new BroadcastChannel(`db-changes:${sharedName}`);
    channel.onmessage = ({ data }: MessageEvent) => {
      const collections = isRecord(data) ? data.collections : undefined;
      if (Array.isArray(collections) && collections.every((name) => typeof name === "string"))
        notifySubscribers(collections);
    };
  }

  /** Runs after a commit: tells this handle's subscribers, then every other handle on the same storage. */
  function notify(collections: Set<string>): void {
    if (!collections.size) return;
    notifySubscribers(collections);
    channel?.postMessage({ collections: [...collections] });
  }

  let closePromise: Promise<void> | undefined;
  const pending = new Set<Promise<unknown>>();
  function run<Result>(operation: () => Promise<Result>): Promise<Result> {
    if (closePromise) return Promise.reject(new Error("Database is closed"));
    const task = ready.then(operation);
    pending.add(task);
    void task.then(
      () => pending.delete(task),
      () => pending.delete(task),
    );
    return task;
  }

  function read<Result>(callback: (tx: EngineReader) => Result | Promise<Result>): Promise<Result> {
    return run(() =>
      storage.transaction(async (tx) =>
        callback({
          get: (collection, id) => readEntity(tx, collection, id, keyOf(collection)),
          state: (collection, id) => readEntityState(tx, collection, id, keyOf(collection)),
          query: async (collection, options) =>
            (await readEntities(tx, collection, options, keyOf(collection))).data,
          queryPage: (collection, options) =>
            readEntities(tx, collection, options, keyOf(collection)),
          count: (collection, options) => readCount(tx, collection, options, keyOf(collection)),
          countBy: (collection, field, options) =>
            readCountBy(tx, collection, field, options, keyOf(collection)),
        }),
      ),
    );
  }

  return {
    read,
    definitionOf,
    get: (collection: string, key: string): Promise<JsonObject | undefined> =>
      read((tx) => tx.get(collection, key)),
    state: (collection: string, key: string): Promise<RecordState<JsonObject>> =>
      read((tx) => tx.state(collection, key)),
    query: (collection: string, options?: QueryOptions<JsonObject>): Promise<JsonObject[]> =>
      read((tx) => tx.query(collection, options)),
    queryPage: (
      collection: string,
      options: PageOptions<JsonObject>,
    ): Promise<QueryPage<JsonObject>> => read((tx) => tx.queryPage(collection, options)),
    count: (collection: string, options?: CountOptions<JsonObject>): Promise<number> =>
      read((tx) => tx.count(collection, options)),
    countBy: (
      collection: string,
      field: string,
      options?: CountOptions<JsonObject>,
    ): Promise<Map<JsonValue | undefined, number>> =>
      read((tx) => tx.countBy(collection, field, options)),
    transaction<Result>(
      callback: (tx: UntypedTransaction) => Result | Promise<Result>,
    ): Promise<Result> {
      return run(async () => {
        const { result, changedCollections } = await storage.transaction((tx) =>
          runDBTransaction(tx, callback, { definitionOf, epoch }),
        );
        notify(changedCollections);
        return result;
      });
    },
    getSyncPosition: async (): Promise<SyncPosition> => ({
      ...(await run(() => readSyncPosition(storage))),
      epoch,
    }),
    bindSpace: (spaceID: SpaceID): Promise<void> => run(() => bindSpace(storage, spaceID)),
    readPendingTransactions: (
      after: MutationID | 0,
      limit: number,
    ): Promise<PendingTransaction[]> => run(() => readPendingTransactions(storage, after, limit)),
    applyPull: (pull: DecodedPull): Promise<boolean> =>
      run(async () => {
        const { applied, changedCollections } = await applyPull(storage, pull);
        notify(changedCollections);
        return applied;
      }),
    subscribe: (callback: (collections: ReadonlySet<string>) => void): (() => void) => {
      // Give each subscription its own entry, even when callers reuse a callback.
      const listener = (collections: ReadonlySet<string>) => callback(collections);
      subscribers.add(listener);
      return () => {
        subscribers.delete(listener);
      };
    },
    close: (): Promise<void> => {
      closePromise ??= Promise.allSettled([ready, ...pending]).then(async () => {
        await storage.close();
        channel?.close();
        channel = undefined;
        subscribers.clear();
      });
      return closePromise;
    },
  };
}

/** A write as captured when the app called it, before it runs. */
type LocalWrite =
  | { readonly kind: "insert"; readonly document: JsonObject }
  | { readonly kind: "update"; readonly document: JsonObject }
  | { readonly kind: "increment"; readonly amounts: Readonly<Record<string, number>> }
  | { readonly kind: "delete" };

/**
 * The mutation a local write records against the entity's current value, or
 * undefined when it changes nothing. Throws for writes the current value does not allow.
 */
function localMutation(
  collection: string,
  entityID: string,
  current: EntityValue,
  write: LocalWrite,
): Mutation | undefined {
  switch (write.kind) {
    case "delete":
      return current === null ? undefined : { kind: "delete", collection, entityID };
    case "insert":
      if (current) throw new Error(`Record already exists: ${collection}/${entityID}`);
      if (current === null)
        throw new Error(`Deleted record ID cannot be reused: ${collection}/${entityID}`);
      return { kind: "create", collection, entityID, value: write.document };
    case "update": {
      if (!current) throw new Error(`Record does not exist: ${collection}/${entityID}`);
      // Send only fields that change, so concurrent edits to other fields survive.
      const changed = Object.fromEntries(
        Object.entries(write.document).filter(
          ([field, value]) =>
            !Object.hasOwn(current, field) ||
            canonicalJSON(value) !== canonicalJSON(current[field]!),
        ),
      );
      return Object.keys(changed).length
        ? { kind: "update", collection, entityID, value: changed }
        : undefined;
    }
    case "increment": {
      if (!current) throw new Error(`Record does not exist: ${collection}/${entityID}`);
      // Adding zero changes nothing, so it is left out, as an update leaves out unchanged fields.
      const amounts = Object.entries(write.amounts).filter(([, amount]) => amount !== 0);
      return amounts.length
        ? { kind: "increment", collection, entityID, value: Object.fromEntries(amounts) }
        : undefined;
    }
    default:
      return absurd(write);
  }
}

async function runDBTransaction<Result>(
  state: SqlTransaction,
  run: (tx: UntypedTransaction) => Result | Promise<Result>,
  {
    definitionOf,
    epoch,
  }: {
    /** A declared collection's definition; throws for any other. */
    definitionOf: (collection: string) => CollectionDefinition;
    /** This client's schema epoch, recorded with the transaction's outbox entry. */
    epoch: Epoch;
  },
): Promise<{ result: Result; changedCollections: Set<string> }> {
  const queue = transactionQueue();
  const changedCollections = new Set<string>();
  const keyOf = (collection: string) => definitionOf(collection).key;
  try {
    const meta = await readSyncMeta(state);
    // The transaction's mutations travel to the server as one outbox entry.
    const mutations: Mutation[] = [];

    // `check` runs at the call, validating the write and copying its values with `validateDocument`,
    // so the caller cannot change them while the write waits; its errors also enter the queue and
    // poison the transaction.
    // What `check` returns as `result` is what the write resolves to.
    const write = <Out>(
      collection: string,
      check: () => { entityID: string; request: LocalWrite; result: Out },
    ) =>
      queue.enqueuePrepared(
        () => {
          const prepared = check();
          validateEntityID(prepared.entityID);
          return prepared;
        },
        async ({ entityID, request, result }) => {
          const { value: current, confirmed } = await getEntity(state, collection, entityID);
          const mutation = localMutation(collection, entityID, current, request);
          const next = mutation ? applyMutation(current, mutation) : current;
          // Checked against the record it makes, as the app reads it, since a field alone cannot
          // tell which variant it belongs to. The whole patch is checked, changed or not, so
          // whether a call fits does not depend on what another device stored.
          if (request.kind === "update" && next) {
            const issues = checkPatch(definitionOf(collection).schema, request.document, () =>
              readRecord(next, keyOf(collection), entityID),
            );
            if (issues.length) throw new SchemaError(collection, issues);
          }
          // An increment's amounts are checked as a patch would be, so it names only declared
          // fields that hold numbers.
          if (request.kind === "increment" && next) {
            const issues = checkPatch(definitionOf(collection).schema, request.amounts, () =>
              readRecord(next, keyOf(collection), entityID),
            );
            if (issues.length) throw new SchemaError(collection, issues);
          }
          if (!mutation) return result;
          const statements = entityChanges(collection, entityID, current, next);
          // The first pending mutation of an entity keeps its confirmed value for rebasing.
          if (confirmed === false) statements.push(confirmedEntry(collection, entityID, current));
          mutations.push(mutation);
          await execAll(state, statements);
          changedCollections.add(collection);
          return result;
        },
      );
    const transactionalDB: UntypedTransaction = {
      insert: (collection, record) =>
        write(collection, () => {
          const definition = definitionOf(collection);
          // Filled before the key is read, since the key may have a default.
          const { document, filled } = insertDocument(collection, definition, record);
          const entityID = recordID(collection, definition.key, document);
          return { entityID, request: { kind: "insert", document }, result: filled };
        }),
      update: (collection, id, patch) =>
        write(collection, () => {
          const document = patchDocument(collection, definitionOf(collection), patch);
          return { entityID: id, request: { kind: "update", document }, result: undefined };
        }),
      increment: (collection, id, amounts) =>
        write(collection, () => {
          const copy = incrementAmounts(collection, definitionOf(collection), amounts);
          return { entityID: id, request: { kind: "increment", amounts: copy }, result: undefined };
        }),
      delete: (collection, id) =>
        write(collection, () => {
          // Throws for an undeclared collection.
          definitionOf(collection);
          return { entityID: id, request: { kind: "delete" }, result: undefined };
        }),
      get: (collection, id) =>
        queue.enqueue(() => readEntity(state, collection, id, keyOf(collection))),
      state: (collection, id) =>
        queue.enqueue(() => readEntityState(state, collection, id, keyOf(collection))),
      query: (collection, options) =>
        queue.enqueue(
          async () => (await readEntities(state, collection, options, keyOf(collection))).data,
        ),
      queryPage: (collection, options) =>
        queue.enqueue(() => readEntities(state, collection, options, keyOf(collection))),
      count: (collection, options) =>
        queue.enqueue(() => readCount(state, collection, options, keyOf(collection))),
      countBy: (collection, field, options) =>
        queue.enqueue(() => readCountBy(state, collection, field, options, keyOf(collection))),
    };
    const result = await run(transactionalDB);
    await queue.finish();
    if (mutations.length) {
      // The relay refuses an oversized transaction for good, and its sync would
      // retry forever, so it fails here, where the app made it. Measured before
      // encryption, which grows it by a third.
      const payloadBytes = utf8.encode(JSON.stringify({ mutations })).byteLength;
      if (payloadBytes > MAX_TRANSACTION_BYTES)
        throw new RangeError(
          `This transaction's changes take ${payloadBytes} bytes; a transaction can sync at most ${MAX_TRANSACTION_BYTES}`,
        );
      const mutationID = meta.nextMutationID;
      await execAll(state, [
        insertOutbox(mutationID, { epoch, mutations }),
        writeSyncMeta({ ...meta, nextMutationID: nextMutationID(mutationID) }),
      ]);
    }
    return { result, changedCollections };
  } catch (error) {
    queue.stop();
    await queue.finish().catch(() => {});
    throw error;
  }
}

export type {
  QueryPage,
  QueryOptions,
  PageOptions,
  CountOptions,
  QueryCursor,
  OrderBy,
  RecordState,
} from "./query";
export type { Where } from "./query";
export type { Watchable } from "./watch";
export {
  s,
  SchemaError,
  type DefaultSchema,
  type Infer,
  type Input,
  type ObjectSchema,
  type OptionalSchema,
  type Schema,
  type SchemaIssue,
  type UnionSchema,
} from "./schema";
export { SpaceMismatchError, SyncUpdateRequiredError } from "./sync";

import { absurd, isRecord } from "@studio/utils";
import { canonicalJSON, transactionQueue } from "./storage";
import type { JsonObject, StorageAdapter, StorageWriter } from "./storage";
import {
  applyMutation,
  confirmedEntry,
  entityChanges,
  getEntity,
  outboxKey,
  readSyncMeta,
  validateDocument,
  validateEntityID,
  writeSyncMeta,
} from "./state";
import type { EntityValue, Mutation, OutboxEntry, PendingTransaction } from "./state";
import { defineIndexes, ensureIndexes, indexChanges } from "./indexes";
import type { IndexSet } from "./indexes";
import { readEntities, readEntity, readEntityState } from "./query";
import type {
  FieldOfType,
  PageOptions,
  QueryOptions,
  QueryPage,
  QueryScalar,
  RecordState,
  Upgrade,
} from "./query";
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

type IndexField<T extends object> = FieldOfType<T, QueryScalar>;
/** A field, or a list of fields for a compound index. */
export type IndexDeclaration<T extends object> =
  | IndexField<T>
  | readonly [IndexField<T>, ...IndexField<T>[]];

/** What a collection holds and how its records are identified, read and indexed. */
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
  /**
   * Indexes to keep. A query uses an index when its `where` requires every one
   * of the index's fields to equal a value. Indexes are local to each device;
   * they change what a query costs, never what it returns.
   */
  readonly indexes?: readonly IndexDeclaration<T>[];
  /**
   * How stored records become the current shape. It receives a record as synced,
   * which may hold fields written by any earlier version of the app, and must
   * return the current shape. It must be pure and idempotent: every client runs
   * it on the same data. Reads apply it; writes and sync never do.
   */
  readonly upgrade?: (stored: JsonObject) => T;
}

/** Declares a collection; its record type comes from `schema`, such as `s.object({ id: s.string() })`. */
export function collection<
  S extends Schema<object, object>,
  Key extends FieldOfType<Infer<S>, string>,
>(definition: {
  schema: S;
  key: Key;
  indexes?: readonly IndexDeclaration<Infer<S>>[];
  upgrade?: (stored: JsonObject) => Infer<S>;
}): CollectionDefinition<Infer<S>, Key, Input<S>> {
  if (!isRecord(definition)) throw new TypeError("Collection definition must be an object");
  const { schema, key, indexes, upgrade } = definition;
  if (!isSchema(schema)) throw new TypeError("Collection schema must come from s");
  if (schema.node.kind !== "object" && schema.node.kind !== "union")
    throw new TypeError("Collection schema must be an object or a union of objects");
  if (typeof key !== "string" || !key) throw new TypeError("Collection key must name a field");
  if (indexes !== undefined && !Array.isArray(indexes))
    throw new TypeError("Indexes must be lists of fields");
  if (upgrade !== undefined && typeof upgrade !== "function")
    throw new TypeError("Upgrade must be a function");
  return Object.freeze({
    // S is Schema<Infer<S>, Input<S>> by their definitions, which TypeScript cannot resolve for a generic S.
    schema: schema as unknown as Schema<Infer<S>, Input<S>>,
    key,
    indexes,
    upgrade,
  });
}

export type Definitions = { readonly [name: string]: CollectionDefinition<any, any, any> };
type RecordOf<D> = D extends CollectionDefinition<infer T, any, any> ? T : never;
type KeyOf<D> = D extends CollectionDefinition<any, infer Key, any> ? Key : never;
type InputOf<D> = D extends CollectionDefinition<any, any, infer In> ? In : never;
type Name<S> = keyof S & string;
type FieldOf<S, C extends Name<S>> = keyof RecordOf<S[C]> & string;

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
    options?: Omit<QueryOptions<RecordOf<S[C]>>, "fields">,
  ): Promise<RecordOf<S[C]>[]>;
  /** Reads the given fields of matching records. */
  query<C extends Name<S>, Field extends FieldOf<S, C>>(
    collection: C,
    options: QueryOptions<RecordOf<S[C]>, Field> & { fields: readonly Field[] },
  ): Promise<Pick<RecordOf<S[C]>, Field>[]>;
  /** Reads one page of matching records, continuing from `cursor`; see `QueryCursor`. */
  queryPage<C extends Name<S>>(
    collection: C,
    options: Omit<PageOptions<RecordOf<S[C]>>, "fields">,
  ): Promise<QueryPage<RecordOf<S[C]>>>;
  /** Reads one page of the given fields of matching records. */
  queryPage<C extends Name<S>, Field extends FieldOf<S, C>>(
    collection: C,
    options: PageOptions<RecordOf<S[C]>, Field> & { fields: readonly Field[] },
  ): Promise<QueryPage<Pick<RecordOf<S[C]>, Field>>>;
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
  storage: StorageAdapter;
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
  const engine = createEngine({ storage, epoch, definitions });
  const port: SyncPort = {
    ...(storage.sharedName === undefined ? {} : { sharedName: storage.sharedName }),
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

/**
 * Reads a declared collection's records: through its upgrade, with the key
 * field holding the entity ID. Every read makes this one fresh object per
 * record, so callers may keep or change what they get.
 */
function readerFor({ key, upgrade }: CollectionDefinition): Upgrade {
  return (stored, entityID) => {
    // A copy, so an upgrade that mutates its input cannot change what is stored.
    const document = upgrade ? (upgrade(structuredClone(stored)) as JsonObject) : stored;
    if (!isRecord(document)) throw new TypeError("Upgrade must return a record");
    return { ...document, [key]: entityID };
  };
}

/** The string-keyed reads a transaction runs, on records as JSON. */
interface EngineReader {
  get(collection: string, key: string): Promise<JsonObject | undefined>;
  state(collection: string, key: string): Promise<RecordState<JsonObject>>;
  query(collection: string, options?: QueryOptions<JsonObject>): Promise<JsonObject[]>;
  queryPage(collection: string, options: PageOptions<JsonObject>): Promise<QueryPage<JsonObject>>;
}

/** A `Transaction`, before `DB<S>` types its records per collection. */
interface UntypedTransaction extends EngineReader {
  insert(collection: string, record: object): Promise<JsonObject>;
  update(collection: string, id: string, patch: object): Promise<void>;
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
  epoch: epochOption = FIRST_EPOCH,
  definitions,
}: {
  storage: StorageAdapter;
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
  const readers = new Map(
    [...definitions].map(([name, definition]) => [name, readerFor(definition)]),
  );
  const readerOf = (collection: string): Upgrade => {
    const reader = readers.get(collection);
    if (!reader) throw new TypeError(`Unknown collection: ${collection}`);
    return reader;
  };
  const indexes = defineIndexes(
    Object.fromEntries([...definitions].map(([name, { indexes }]) => [name, indexes])),
    readerOf,
    // Index entries hold what reads see, so they are rebuilt when the key field or upgrade changes.
    (collection) => {
      const definition = definitions.get(collection);
      return (
        definition &&
        canonicalJSON({ key: definition.key, upgrade: definition.upgrade?.toString() ?? null })
      );
    },
  );
  // Build or rebuild indexes on open, so the first query does not wait for it.
  const ready = storage.write(async (tx) => {
    await initializeSyncState(tx);
    await ensureIndexes(tx, indexes);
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
  if (storage.sharedName !== undefined && typeof BroadcastChannel === "function") {
    channel = new BroadcastChannel(`db-changes:${storage.sharedName}`);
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
      storage.read((state) =>
        callback({
          get: (collection, key) => readEntity(state, collection, key, readerOf(collection)),
          state: (collection, key) => readEntityState(state, collection, key, readerOf(collection)),
          query: async (collection, options) =>
            (await readEntities(state, collection, options, readerOf(collection), indexes)).data,
          queryPage: (collection, options) =>
            readEntities(state, collection, options, readerOf(collection), indexes),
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
    transaction<Result>(
      callback: (tx: UntypedTransaction) => Result | Promise<Result>,
    ): Promise<Result> {
      return run(async () => {
        const { result, changedCollections } = await storage.write((tx) =>
          runDBTransaction(tx, callback, { indexes, definitionOf, epoch }),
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
        const { applied, changedCollections } = await applyPull(storage, pull, indexes);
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
    default:
      return absurd(write);
  }
}

async function runDBTransaction<Result>(
  state: StorageWriter,
  run: (tx: UntypedTransaction) => Result | Promise<Result>,
  {
    indexes,
    definitionOf,
    epoch,
  }: {
    indexes: IndexSet;
    /** A declared collection's definition; throws for any other. */
    definitionOf: (collection: string) => CollectionDefinition;
    /** This client's schema epoch, recorded with the transaction's outbox entry. */
    epoch: Epoch;
  },
): Promise<{ result: Result; changedCollections: Set<string> }> {
  const queue = transactionQueue();
  const changedCollections = new Set<string>();
  const { upgradeFor } = indexes;
  try {
    const meta = await readSyncMeta(state);
    await ensureIndexes(state, indexes);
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
              upgradeFor(collection)(next, entityID),
            );
            if (issues.length) throw new SchemaError(collection, issues);
          }
          if (!mutation) return result;
          const { puts, removes } = entityChanges(collection, entityID, current, next);
          const indexed = indexChanges(indexes, collection, entityID, current, next);
          puts.push(...indexed.puts);
          removes.push(...indexed.removes);
          // The first pending mutation of an entity keeps its confirmed value for rebasing.
          if (confirmed === false) puts.push(confirmedEntry(collection, entityID, current));
          mutations.push(mutation);
          if (removes.length) await state.removeMany(removes);
          await state.putMany(puts);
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
      delete: (collection, id) =>
        write(collection, () => {
          // Throws for an undeclared collection.
          definitionOf(collection);
          return { entityID: id, request: { kind: "delete" }, result: undefined };
        }),
      get: (collection, key) =>
        queue.enqueue(() => readEntity(state, collection, key, upgradeFor(collection))),
      state: (collection, key) =>
        queue.enqueue(() => readEntityState(state, collection, key, upgradeFor(collection))),
      query: (collection, options) =>
        queue.enqueue(
          async () =>
            (await readEntities(state, collection, options, upgradeFor(collection), indexes)).data,
        ),
      queryPage: (collection, options) =>
        queue.enqueue(() =>
          readEntities(state, collection, options, upgradeFor(collection), indexes),
        ),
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
      await state.putMany([
        { key: outboxKey(mutationID), value: { epoch, mutations } satisfies OutboxEntry },
      ]);
      await writeSyncMeta(state, { ...meta, nextMutationID: nextMutationID(mutationID) });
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

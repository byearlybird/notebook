import { createDB } from "./database";
import type { DB, DBOptions, Definitions } from "./database";
import type { Relay } from "./relay-http";
import type { BlobID, SpaceID } from "@byearlybird/starling-protocol/ids";
import type { JsonValue, StorageAdapter, StorageDescriptor } from "./storage";
import { scanAll } from "./state";
import { createSyncClient } from "./sync-client";
import type { SyncClient, SyncStatus } from "./sync-client";
import { isFileRef } from "./encryption";
import type { AccountKey } from "./encryption";
import { createFiles } from "./files";
import type { BlobStore, BlobStoreDescriptor, Files } from "./files";
import { memoryBlobs } from "./blobs-memory";

export type SpaceOptions<S extends Definitions> = {
  storage: StorageDescriptor;
  /** Where the space syncs once `startSync` is called. */
  relay: Relay;
  /** The schema's compatibility epoch, 1 by default; see `DBOptions`. */
  epoch?: number;
  collections: DBOptions<S>["collections"];
  /**
   * Where files are kept on this device, such as `indexedDBBlobs`. Adding
   * files needs it; without it, files can still be read, and downloads are
   * kept in memory.
   */
  blobs?: BlobStoreDescriptor;
  /** Downloaded files stay on this device until they total this many bytes; 256 MiB by default. Files waiting to upload always stay. */
  fileCacheBytes?: number;
};

/** One space's data and sync status. Reads and writes work offline, whether or not sync has started. */
export type Space<S extends Definitions = Definitions> = Omit<DB<S>, "~sync" | "close"> & {
  /**
   * The space's files, encrypted end to end like its records: store the
   * `FileRef` that `files.put` returns in a record, and read the file back
   * with `files.get`. They upload while sync runs.
   */
  readonly files: Files;
  readonly status: SyncStatus;
  /** Calls back whenever `status` changes. */
  onStatus(callback: (status: SyncStatus) => void): () => void;
  /**
   * Syncs in the background with `spaceID`, the signed-in account's space,
   * such as once the user signs in, and resolves once it has started; does
   * nothing if it already has. Rejects with a SpaceMismatchError when this
   * device's data synced with another space, which then never syncs here.
   * Everything syncs encrypted with `accountKey`, the account's key, unlocked
   * with `unlockAccountKey` or made with `createAccountKey`.
   */
  startSync(accountKey: AccountKey, spaceID: SpaceID): Promise<void>;
  /** Stops background sync, such as on signing out. Does nothing if it has not started. */
  stopSync(): void;
  /** One sync attempt now; see `SyncClient.sync`. Rejects unless sync has started. */
  syncNow(): Promise<void>;
  /**
   * Whether this device holds changes the relay has not acknowledged, or files
   * it has not received, such as before signing out: deleting local data then
   * would lose them.
   */
  hasPendingChanges(): Promise<boolean>;
  /** Stops sync, then closes storage. */
  close(): Promise<void>;
};

// One object, so `status` reads the same value until it changes, as React's useSyncExternalStore requires.
const stoppedStatus: SyncStatus = { kind: "stopped" };

/** Opens a space's storage. Sync waits for `startSync`. Rejects if the storage cannot open. */
export async function openSpace<const S extends Definitions>({
  storage,
  relay,
  epoch,
  collections,
  blobs,
  fileCacheBytes,
}: SpaceOptions<S>): Promise<Space<S>> {
  const adapter = await storage.open();
  let db: DB<S>;
  try {
    db = createDB({ storage: adapter, epoch, collections });
  } catch (error) {
    await adapter.close();
    throw error;
  }
  try {
    // Awaits opening, so storage failures reject here.
    await db["~sync"].getSyncPosition();
  } catch (error) {
    await db.close();
    throw error;
  }
  let store: BlobStore;
  try {
    store = await (blobs ?? memoryBlobs()).open();
  } catch (error) {
    await db.close();
    throw error;
  }
  const files = createFiles({
    store,
    transport: relay.files,
    spaceID: async () => (await db["~sync"].getSyncPosition()).spaceID,
    referenced: () => referencedBlobs(adapter),
    cacheBytes: fileCacheBytes,
    writable: blobs !== undefined,
  });
  return spaceOf(db, relay, files);
}

/**
 * Every blob that a visible record names, found by its `FileRef` anywhere in
 * the record. Read in one transaction, so a commit moving a reference between
 * records can't land between pages and hide it.
 */
export async function referencedBlobs(adapter: StorageAdapter): Promise<Set<BlobID>> {
  const found = new Set<BlobID>();
  const visit = (value: JsonValue) => {
    if (Array.isArray(value)) value.forEach(visit);
    else if (isFileRef(value)) found.add(value.blobID);
    else if (value !== null && typeof value === "object") Object.values(value).forEach(visit);
  };
  await adapter.read(async (tx) => {
    for await (const { value } of scanAll(tx, ["live"])) visit(value);
  });
  return found;
}

type Running = { sync: SyncClient; stop: () => void; unsubscribe: () => void };

function spaceOf<S extends Definitions>(
  db: DB<S>,
  relay: Relay,
  files: ReturnType<typeof createFiles>,
): Space<S> {
  const { "~sync": port, close, ...data } = db;
  const listeners = new Set<() => void>();
  const notify = () => {
    for (const listener of Array.from(listeners)) listener();
  };

  let running: Running | undefined;
  let starting: Promise<void> | undefined;
  // `stopSync` and `close` move this on, so a start they overtake does not begin.
  let generation = 0;
  let closed = false;

  async function start(startedAt: number, accountKey: AccountKey, spaceID: SpaceID): Promise<void> {
    // Does nothing for the space the data already synced with, and rejects for another.
    await port.bindSpace(spaceID);
    if (startedAt !== generation) return;
    const sync = createSyncClient(db, { spaceID, transport: relay, accountKey });
    running = { sync, stop: sync.start(), unsubscribe: sync.subscribe(notify) };
    files.attach(spaceID, sync);
    notify();
  }

  function stopSync(): void {
    generation++;
    starting = undefined;
    if (!running) return;
    files.detach();
    running.stop();
    running.unsubscribe();
    running = undefined;
    notify();
  }

  const space: Space<S> = {
    ...data,
    files: files.files,
    get status() {
      return running?.sync.status ?? stoppedStatus;
    },
    onStatus(callback) {
      const listener = () => callback(space.status);
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    startSync(accountKey, spaceID) {
      if (closed) return Promise.reject(new Error("The space is closed"));
      if (running) return Promise.resolve();
      if (starting) return starting;
      const attempt = start(generation, accountKey, spaceID).finally(() => {
        if (starting === attempt) starting = undefined;
      });
      starting = attempt;
      return attempt;
    },
    stopSync,
    async syncNow() {
      if (!running) throw new Error("Sync has not started; call startSync first");
      await running.sync.sync();
    },
    async hasPendingChanges() {
      return (
        (await port.readPendingTransactions(0, 1)).length > 0 || (await files.hasPendingUploads())
      );
    },
    async close() {
      closed = true;
      stopSync();
      await files.close();
      await close();
    },
  };
  return space;
}

export { collection, type, SyncUpdateRequiredError, SpaceMismatchError } from "./database";
export type {
  CollectionDefinition,
  Definitions,
  IndexDeclaration,
  ReadTransaction,
  RecordType,
  Transaction,
  Watchable,
} from "./database";
export type {
  OrderBy,
  QueryBuilder,
  QueryCondition,
  QueryCursor,
  QueryFilter,
  QueryOptions,
  QueryResult,
  RecordState,
} from "./database";
export type { SyncStatus } from "./sync-client";
export {
  createAccountKey,
  unlockAccountKey,
  changePassphrase,
  parseKeyBundle,
  WrongPassphraseError,
  UnknownKeyError,
  MIN_PASSPHRASE_LENGTH,
  ENCRYPTED_FORMAT,
  type AccountKey,
  type KeyBundle,
} from "./encryption";
export { httpRelay, type Relay } from "./relay-http";
export { RelayError } from "../http";
export { isFileRef, FileIntegrityError, type FileRef } from "./encryption";
export {
  FileNotAvailableError,
  FileRefusedError,
  type BlobStoreDescriptor,
  type Files,
  type FileStatus,
  type FileTransport,
} from "./files";
export type { StorageDescriptor } from "./storage";

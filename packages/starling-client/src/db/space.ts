import { createDB } from "./database";
import type { DB, DBOptions, Definitions } from "./database";
import type { Relay } from "./relay-http";
import type { SpaceID } from "@byearlybird/starling-protocol/ids";
import type { StorageDescriptor } from "./storage";
import { createSyncClient } from "./sync-client";
import type { SyncClient, SyncStatus } from "./sync-client";
import type { Mutation } from "./state";
import { newSpaceID } from "@byearlybird/starling-protocol/ids";
import { newLabelKey } from "./encryption";
import type { AccountKey } from "./encryption";
import { receiveAsPull } from "./sync";
import { listeners } from "@studio/utils";

export type SpaceOptions<S extends Definitions> = {
  storage: StorageDescriptor;
  /** Where the space syncs once `startSync` is called. */
  relay: Relay;
  /** The schema's compatibility epoch, 1 by default; see `DBOptions`. */
  epoch?: number;
  collections: DBOptions<S>["collections"];
};

/** One space's data and sync status. Reads and writes work offline, whether or not sync has started. */
export type Space<S extends Definitions = Definitions> = Omit<DB<S>, "~sync" | "close"> & {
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
   * Whether this device holds changes the relay has not acknowledged, such as
   * before signing out: deleting local data then would lose them.
   */
  hasPendingChanges(): Promise<boolean>;
  /** Stops sync, then closes storage. */
  close(): Promise<void>;
};

// One object, so `status` reads the same value until it changes, as React's useSyncExternalStore requires.
const stoppedStatus: SyncStatus = { kind: "stopped" };

/**
 * A space for tests of an app's data and views, from `openSpace` in the
 * testing module, which can also store records as other app versions wrote
 * them.
 */
export type TestSpace<S extends Definitions = Definitions> = Space<S> & {
  /**
   * Applies changes as the relay would deliver them from another device, one
   * transaction each. Nothing checks them against the collections' schemas, as
   * nothing checks pulled changes, so a test can store a record as an older
   * app version wrote it, or a damaged one, and see what the app makes of it.
   * The changes take versions no relay holds, so it rejects for a space
   * that has started sync, and binds the data to a space no relay holds, so it
   * never syncs afterwards: `startSync` rejects with a SpaceMismatchError.
   */
  receive(...changes: readonly Mutation[]): Promise<void>;
};

/** Opens a space's storage. Sync waits for `startSync`. Rejects if the storage cannot open. */
export async function openSpace<const S extends Definitions>(
  options: SpaceOptions<S>,
): Promise<Space<S>> {
  return (await open(options)).space;
}

/** Opens a space as `openSpace` does, with `receive` for tests. */
export async function openTestSpace<const S extends Definitions>(
  options: SpaceOptions<S>,
): Promise<TestSpace<S>> {
  const { space, receive } = await open(options);
  // Assigned rather than spread, so `status` stays a getter.
  return Object.assign(space, { receive });
}

async function open<const S extends Definitions>({
  storage,
  relay,
  epoch,
  collections,
}: SpaceOptions<S>): Promise<Opened<S>> {
  const database = await storage.open();
  let db: DB<S>;
  try {
    db = createDB({ storage: database, sharedName: storage.sharedName, epoch, collections });
  } catch (error) {
    await database.close();
    throw error;
  }
  try {
    // Awaits opening, so storage failures reject here.
    await db["~sync"].getSyncPosition();
  } catch (error) {
    await db.close();
    throw error;
  }
  return spaceOf(db, relay);
}

type Opened<S extends Definitions> = {
  space: Space<S>;
  receive: TestSpace<S>["receive"];
};

type Running = { sync: SyncClient; stop: () => void; unsubscribe: () => void };

function spaceOf<S extends Definitions>(db: DB<S>, relay: Relay): Opened<S> {
  const { "~sync": port, close, ...data } = db;
  const { notify, subscribe } = listeners();

  let running: Running | undefined;
  let starting: Promise<void> | undefined;
  // `stopSync` and `close` move this on, so a start they overtake does not begin.
  let generation = 0;
  let closed = false;
  // The space `receive` bound this data to, which no relay holds.
  let receivedInto: SpaceID | undefined;
  let labelKey: CryptoKey | undefined;

  async function start(startedAt: number, accountKey: AccountKey, spaceID: SpaceID): Promise<void> {
    // Does nothing for the space the data already synced with, and rejects for another.
    await port.bindSpace(spaceID);
    if (startedAt !== generation) return;
    const sync = createSyncClient(db, { spaceID, transport: relay, accountKey });
    running = { sync, stop: sync.start(), unsubscribe: sync.subscribe(notify) };
    notify();
  }

  function stopSync(): void {
    generation++;
    starting = undefined;
    if (!running) return;
    running.stop();
    running.unsubscribe();
    running = undefined;
    notify();
  }

  const space: Space<S> = {
    ...data,
    get status() {
      return running?.sync.status ?? stoppedStatus;
    },
    onStatus(callback) {
      return subscribe(() => callback(space.status));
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
      return (await port.readPendingTransactions(1)).length > 0;
    },
    async close() {
      closed = true;
      stopSync();
      await close();
    },
  };
  async function receive(...changes: readonly Mutation[]): Promise<void> {
    if (closed) throw new Error("The space is closed");
    if (running || starting) throw new Error("receive only works on a space that never syncs");
    if (!changes.length) return;
    const { spaceID } = await port.getSyncPosition();
    if (spaceID !== null && spaceID !== receivedInto)
      throw new Error("receive only works on a space that never synced");
    // The changes take made-up versions, so the data is bound to a space no relay
    // holds: startSync then rejects with a SpaceMismatchError, even once storage reopens.
    receivedInto ??= newSpaceID();
    await port.bindSpace(receivedInto);
    // The space never syncs, so its labels need only be its own.
    labelKey ??= await newLabelKey();
    for (const change of changes) {
      if (!(await receiveAsPull(port, labelKey, change)))
        throw new Error("receive overlapped another; await each call in turn");
    }
  }

  return { space, receive };
}

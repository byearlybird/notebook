import { SpaceMismatchError } from "@byearlybird/starling-client";
import type { SessionData } from "@byearlybird/starling-client";
import { parseSpaceID } from "@byearlybird/starling-protocol/ids";
import type { SpaceID } from "@byearlybird/starling-protocol/ids";
import { listeners } from "@studio/utils";

// Which file holds an app's StarlingDB records, and when it syncs: the Starling session's side
// of such a database (docs/decisions/plates-starlingdb.md). Signed out, the records are in one
// local file. Each account space has a file of its own, so what a device holds is only ever the
// signed-in account's: a file is named for the one space it syncs with.

/**
 * The file the app reads and writes. An account's file syncs once the device holds the
 * account's secret; without it the file opens as it was left, and syncs nothing.
 */
export type DataTarget =
  | { readonly kind: "local" }
  | { readonly kind: "account-unsynced"; readonly spaceID: SpaceID }
  | { readonly kind: "account-syncing"; readonly spaceID: SpaceID; readonly secret: CryptoKey };

export const LOCAL: DataTarget = { kind: "local" };

/** The file of the app called `name` that holds the target, in the page's OPFS. */
export function dataFile(name: string, target: DataTarget): string {
  return target.kind === "local" ? `${name}.starling` : `${name}-${target.spaceID}.starling`;
}

/** What this needs of an open database: a `Handle` of `@starlingdb/worker` has it. */
type DataHandle = {
  sync(): Promise<void>;
  close(): Promise<void>;
  destroy(): Promise<void>;
};

export type AccountDataOptions<Db extends DataHandle> = {
  /** The app, as in `<name>:space`, where the space this device syncs with is remembered. */
  name: string;
  /** Opens a target's database, as `client.open` does. */
  open: (target: DataTarget) => Db;
  /** Whether the database holds no records. */
  isEmpty: (db: Db) => Promise<boolean>;
  /**
   * Adds every record of `from` that `to` lacks, leaving what `to` holds as it is, so that doing
   * it twice adds nothing.
   */
  copy: (from: Db, to: Db) => Promise<void>;
  /** Where the space is remembered: `localStorage`. */
  storage: Pick<Storage, "getItem" | "setItem" | "removeItem">;
  /** Loads the page again, so the database opens afresh. */
  reload: () => void;
  /** Calls back with the error when the server answers a sync 401; returns a function that stops it. */
  onSessionRefused: SessionData["onSessionRefused"];
};

export type AccountData = {
  /** The file to show, or undefined while the session has yet to say whether an account's file syncs. */
  readonly target: DataTarget | undefined;
  /** Calls back whenever `target` changes. */
  subscribe: (listener: () => void) => () => void;
  /**
   * Shows the account's file without syncing, if the session has not started sync by now: call
   * it once the session knows who the device works as.
   */
  settle(): void;
  /** Syncs the file of `spaceID`, sealed with `secret`; see `SessionData.startSync`. */
  start(secret: CryptoKey, spaceID: SpaceID): Promise<void>;
  readonly session: SessionData;
};

export function accountData<Db extends DataHandle>({
  name,
  open,
  isEmpty,
  copy,
  storage,
  reload,
  onSessionRefused,
}: AccountDataOptions<Db>): AccountData {
  const spaceKey = `${name}:space`;
  const changes = listeners();

  function boundSpace(): SpaceID | undefined {
    const saved = parseSpaceID(storage.getItem(spaceKey));
    return saved.ok ? saved.value : undefined;
  }

  // With a space remembered, the file to show waits on the session: opened without its sync
  // options, a file would not sync until the page loaded again.
  let target: DataTarget | undefined = boundSpace() === undefined ? LOCAL : undefined;
  function show(next: DataTarget) {
    target = next;
    changes.notify();
  }

  /** The file the device holds, whatever the session has said so far. */
  function held(): DataTarget {
    if (target) return target;
    const spaceID = boundSpace();
    return spaceID === undefined ? LOCAL : { kind: "account-unsynced", spaceID };
  }

  /**
   * Moves what the device made signed out into the account's file, where it syncs. A copy adds
   * only what the account lacks, so doing this twice, after a failure between the two steps,
   * adds nothing.
   */
  async function joinAccount(account: DataTarget): Promise<void> {
    const local = open(LOCAL);
    if (!(await isEmpty(local))) {
      const joined = open(account);
      try {
        await copy(local, joined);
      } finally {
        await joined.close();
      }
    }
    await local.destroy();
  }

  async function start(secret: CryptoKey, spaceID: SpaceID): Promise<void> {
    const bound = boundSpace();
    if (bound !== undefined && bound !== spaceID) throw new SpaceMismatchError(bound, spaceID);
    if (target?.kind === "account-syncing") return;
    if (target?.kind === "account-unsynced") {
      // The file is open without sync, and its options hold for as long as it is open.
      reload();
      return;
    }
    const account: DataTarget = { kind: "account-syncing", spaceID, secret };
    if (bound === undefined) {
      await joinAccount(account);
      storage.setItem(spaceKey, spaceID);
    }
    show(account);
  }

  return {
    get target() {
      return target;
    },
    subscribe: changes.subscribe,
    settle() {
      if (!target) show(held());
    },
    start,
    session: {
      startSync: (key, spaceID) => start(key.secret, spaceID),
      async hasPendingChanges() {
        const current = held();
        const db = open(current);
        try {
          if (current.kind !== "account-syncing") return !(await isEmpty(db));
          // StarlingDB keeps no list of what it has yet to send, so in step is the only proof.
          return await db.sync().then(
            () => false,
            () => true,
          );
        } finally {
          await db.close();
        }
      },
      onSessionRefused,
      async delete() {
        const current = held();
        await Promise.all([
          open(LOCAL).destroy(),
          current.kind === "local" ? undefined : open(current).destroy(),
        ]);
        storage.removeItem(spaceKey);
      },
    },
  };
}

import { parseSpaceID } from "@byearlybird/starling-protocol/ids";
import type { SpaceID } from "@byearlybird/starling-protocol/ids";
import { listeners } from "@studio/utils";
import { SpaceMismatchError } from "./session";
import type { SessionData } from "./session";

// Each account space has a file of its own, so what a device holds is only ever the signed-in
// account's (docs/adr/0005-app-records-in-starlingdb.md).

/** Without the account's secret, its file opens as it was left and syncs nothing. */
export type DataTarget =
  | { readonly kind: "local" }
  | { readonly kind: "account-unsynced"; readonly spaceID: SpaceID }
  | { readonly kind: "account-syncing"; readonly spaceID: SpaceID; readonly secret: CryptoKey };

export const LOCAL: DataTarget = { kind: "local" };

export function dataFile(name: string, target: DataTarget): string {
  return target.kind === "local" ? `${name}.starling` : `${name}-${target.spaceID}.starling`;
}

/** One StarlingDB handle, or an app's own over several, such as one per document. */
export type DataHandle = {
  sync(): Promise<void>;
  close(): Promise<void>;
  destroy(): Promise<void>;
};

/** What only the app knows of its data: how to open all of it, and how it joins an account. */
export type AppData<Db extends DataHandle> = {
  /** Everything the app keeps for `target`, as one handle. */
  open: (target: DataTarget) => Db;
  isEmpty: (db: Db) => Promise<boolean>;
  /** Has to leave what `to` holds as it is, so that doing it twice adds nothing. */
  copy: (from: Db, to: Db) => Promise<void>;
};

export type AccountDataOptions<Db extends DataHandle> = AppData<Db> & {
  /** Prefixes `<name>:space`, where the device remembers the space its data syncs with. */
  name: string;
  storage: Pick<Storage, "getItem" | "setItem" | "removeItem">;
  reload: () => void;
  onSessionRefused: SessionData["onSessionRefused"];
};

export type AccountData = {
  /** Undefined while the session has yet to say whether an account's file syncs. */
  readonly target: DataTarget | undefined;
  subscribe: (listener: () => void) => () => void;
  /**
   * Shows the account's file without syncing, if the session has not started sync by now: call
   * it once the session knows who the device works as.
   */
  settle(): void;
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

  function held(): DataTarget {
    if (target) return target;
    const spaceID = boundSpace();
    return spaceID === undefined ? LOCAL : { kind: "account-unsynced", spaceID };
  }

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

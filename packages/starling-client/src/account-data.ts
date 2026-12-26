import type { SpaceID } from "@studio/contract/ids";
import { listeners } from "@studio/utils";
import { deriveFieldKey } from "./account-key";
import type { Binding, BindingStore } from "./binding";
import type { SessionData } from "./session";

// Each account space has a file of its own, so what a device holds is only ever the signed-in
// account's.

/** An account's file holds ciphertext, so it opens only with `fieldKey`, whether or not it syncs. */
export type DataTarget =
  | { readonly kind: "local" }
  | {
      readonly kind: "account-unsynced" | "account-syncing";
      readonly spaceID: SpaceID;
      readonly fieldKey: Uint8Array;
    };

export const LOCAL: DataTarget = { kind: "local" };

export function dataFile(name: string, target: DataTarget): string {
  // Not `<name>.starling` or `<name>-encrypted-<space>.starling`, where a device may still hold a
  // file that StarlingDB 0.2 wrote, which later versions refuse to open.
  return target.kind === "local" ? `${name}-v2.starling` : `${name}-v2-${target.spaceID}.starling`;
}

/** One StarlingDB handle, or an app's own over several, such as one per document. */
export type DataHandle = {
  sync(): Promise<void>;
  close(): Promise<void>;
  destroy(): Promise<void>;
};

export type AppData<Db extends DataHandle> = {
  open: (target: DataTarget) => Db;
  isEmpty: (db: Db) => Promise<boolean>;
  /** Has to leave what `to` holds as it is, so that doing it twice adds nothing. */
  copy: (from: Db, to: Db) => Promise<void>;
};

export type AccountDataOptions<Db extends DataHandle> = AppData<Db> & {
  binding: BindingStore;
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
  /** Needs a binding, which signing in writes. */
  start(secret: CryptoKey, spaceID: SpaceID): Promise<void>;
  readonly session: SessionData;
};

/** Null without the key too: nothing in the space's file can be read or written then. */
const boundSpace = (binding: Binding | null): SpaceID | null =>
  binding?.key ? binding.spaceID : null;

async function targetOf(binding: Binding | null): Promise<DataTarget> {
  if (!binding?.key || !binding.spaceID) return LOCAL;
  const fieldKey = await deriveFieldKey(binding.key.secret);
  return { kind: "account-unsynced", spaceID: binding.spaceID, fieldKey };
}

export function accountData<Db extends DataHandle>({
  open,
  isEmpty,
  copy,
  binding,
  reload,
  onSessionRefused,
}: AccountDataOptions<Db>): AccountData {
  const changes = listeners();

  // With a space bound, the file to show waits on the session: opened without its sync
  // options, a file would not sync until the page loaded again.
  let target: DataTarget | undefined;
  function show(next: DataTarget) {
    target = next;
    changes.notify();
  }
  async function held(): Promise<DataTarget> {
    return target ?? targetOf(await binding.read());
  }
  void binding.read().then(
    (saved) => {
      if (!target && !boundSpace(saved)) show(LOCAL);
    },
    (error: unknown) => console.error("Could not read whose data this device holds", error),
  );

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

  // The last start, which `settle` waits out: it takes a moment to derive the key, and showing the
  // file unsynced in that moment would open it without its sync options.
  let starting: Promise<void> | undefined;
  function start(secret: CryptoKey, spaceID: SpaceID): Promise<void> {
    starting = showSyncing(secret, spaceID);
    return starting;
  }

  async function showSyncing(secret: CryptoKey, spaceID: SpaceID): Promise<void> {
    const saved = await binding.read();
    if (!saved) throw new Error("Sign in first");
    const bound = boundSpace(saved);
    if (bound !== null && bound !== spaceID) {
      throw new Error(`This device's data syncs with space ${bound}, not ${spaceID}`);
    }
    if (target?.kind === "account-syncing") return;
    if (target?.kind === "account-unsynced") {
      // The file is open without sync, and its options hold for as long as it is open.
      reload();
      return;
    }
    const account: DataTarget = {
      kind: "account-syncing",
      spaceID,
      fieldKey: await deriveFieldKey(secret),
    };
    if (bound === null) {
      await joinAccount(account);
      await binding.update((current) => current && { ...current, spaceID });
    }
    show(account);
  }

  return {
    get target() {
      return target;
    },
    subscribe: changes.subscribe,
    settle() {
      // A start that failed has told its caller, and the file then shows unsynced.
      void Promise.allSettled([starting])
        .then(held)
        .then((next) => {
          if (!target) show(next);
        });
    },
    start,
    session: {
      startSync: (key, spaceID) => start(key.secret, spaceID),
      async hasPendingChanges() {
        const current = await held();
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
        const bound = await targetOf(await binding.read());
        await Promise.all([
          open(LOCAL).destroy(),
          bound.kind === "local" ? undefined : open(bound).destroy(),
        ]);
        await binding.update((saved) => saved && { ...saved, spaceID: null });
      },
    },
  };
}

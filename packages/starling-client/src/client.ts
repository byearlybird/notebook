import { openSpace } from "./db/space";
import type { Space, SpaceOptions } from "./db/space";
import type { Definitions } from "./db/database";
import type { AccountKey } from "./db/encryption";
import type { BlobStoreDescriptor } from "./db/files";
import { httpRelay } from "./db/relay-http";
import type { Relay } from "./db/relay-http";
import type { StorageDescriptor } from "./db/storage";
import { SpaceMismatchError } from "./db/sync";
import { indexedDBBlobs } from "./db/blobs-indexeddb";
import type { User } from "@byearlybird/starling-protocol/account";
import type { SpaceID } from "@byearlybird/starling-protocol/ids";
import { absurd, listeners } from "@studio/utils";
import { relayBase } from "./db/http";
import { indexedDBStorage } from "./db/storage-indexeddb";
import { retryDelayMs } from "./db/retry";
import { httpAccountClient, localSessionCache } from "./accounts";
import type { AccountClient, SavedSession, SessionCache } from "./accounts";
import { browserDevice } from "./device";
import type { Device, StorageNames } from "./device";
import { isChecked } from "./encryption";
import type {
  ActionsOf,
  Checked,
  Encryption,
  EncryptionState,
  OpenedEncryption,
  StateOf,
} from "./encryption";
import { passphraseEncryption } from "./passphrase";
import type { PassphraseEncryption } from "./passphrase";

// One account's data on one device (docs/decisions/starling-packages.md):
// who the device syncs as, and the space that syncs once its encryption
// provider is ready (docs/decisions/encryption.md).
// Local data only ever belongs to the account signed in, or to no account.

/**
 * Who this device works as, and whether it can sync. `K` is the encryption
 * provider's state, nested in `signed-in`.
 */
export type Session<K extends EncryptionState = EncryptionState> =
  /** Finding out: the server has not confirmed a session, or the encryption provider is still checking. `account` is the one this device last saw, if any. */
  | { readonly kind: "starting"; readonly account: User | null }
  /** No session: everything works on this device, and nothing syncs until the user signs in. */
  | { readonly kind: "signed-out" }
  /**
   * The server ended this device's session, such as by expiry, before some
   * changes synced. The device keeps working as `account`, without syncing,
   * until the user signs in again (as anyone else, the data goes) or removes the data.
   */
  | { readonly kind: "ended"; readonly account: User }
  /**
   * The device works as `account`. The space syncs once `encryption` is
   * `ready`; its other kinds say what the provider needs first, such as a
   * passphrase. `confirmed` is false while the server has not confirmed the
   * session, such as offline.
   */
  | {
      readonly kind: "signed-in";
      readonly account: User;
      readonly confirmed: boolean;
      readonly encryption: Checked<K>;
    };

export type ClientActions = {
  /** Emails a sign-in code. */
  requestCode: (email: string) => Promise<void>;
  /** Signs in with the emailed code. What this device made before signing in joins the account. */
  verifyCode: (email: string, code: string) => Promise<void>;
  /** Whether this device holds changes or files the relay has not received, which signing out or removing local data loses. */
  hasUnsyncedChanges: () => Promise<boolean>;
  /** Ends the session, then deletes this device's data and reloads; what synced stays in the account. */
  signOut: () => Promise<void>;
  /** Deletes this device's data and reloads, such as what an `ended` session left. */
  removeLocalData: () => Promise<void>;
};

export type Client<S extends Definitions = Definitions, E extends Encryption = Encryption> = {
  /** The account's data. Reads and writes work whatever the session's state. */
  readonly space: Space<S>;
  readonly session: Session<StateOf<E>>;
  /** Calls back whenever `session` changes. */
  subscribe: (listener: () => void) => () => void;
  readonly actions: ClientActions;
  /** The encryption provider's actions, such as `passphraseEncryption`'s `unlock`. */
  readonly encryption: ActionsOf<E>;
  /** Stops syncing and closes the space. */
  close(): Promise<void>;
};

export type ClientOptions<S extends Definitions, E extends Encryption = PassphraseEncryption> = {
  /** Names what the app keeps on the device, as `<name>:data`, `<name>:files`, `<name>:keys` and `<name>:session`. */
  name: string;
  collections: SpaceOptions<S>["collections"];
  /** The schema's compatibility epoch; see `openSpace`. */
  epoch?: number;
  /**
   * How this device comes by the account's key, which encrypts everything that
   * syncs: `passphraseEncryption()` by default, where devices unlock it with
   * the user's passphrase.
   */
  encryption?: E;
  /**
   * Goes in front of `relay/`, below which the server serves every route: a
   * path on the page's origin, as `/sync` reaches /sync/relay/, or an absolute
   * URL for a server elsewhere, as `https://api.example.com` reaches
   * https://api.example.com/relay/. None by default, which reaches /relay/ on
   * the page's origin. Its path must be the `basePath` `createServer` was given.
   */
  basePath?: string | URL;
  /** Syncs files through the server, which needs its `createServer` to be given `files`; otherwise files stay on this device. Off by default. */
  syncFiles?: boolean;
  /** Downloaded files stay on this device until they total this many bytes; see `openSpace`. */
  fileCacheBytes?: number;
  /** Other names for what the app keeps on the device, such as names an app used before. */
  names?: Partial<StorageNames>;
  // Each part below defaults to the browser's, named after `name`, or to the server's routes under `basePath`. Tests replace them.
  storage?: StorageDescriptor;
  blobs?: BlobStoreDescriptor;
  relay?: Relay;
  accounts?: AccountClient;
  session?: SessionCache;
  device?: Device;
};

type AccountState =
  /** The server has not confirmed a session yet, or cannot be reached: the device works as the session it last saved, if any. */
  | { readonly kind: "unconfirmed"; readonly saved: SavedSession | null }
  | { readonly kind: "signed-out" }
  /** The server ended the session this device saved; `unsynced` once it is known to have left changes that have not synced. */
  | { readonly kind: "ended"; readonly saved: SavedSession; readonly unsynced: boolean }
  | { readonly kind: "signed-in"; readonly account: User };

/** What the space syncs: the account's space, with the provider's key. */
type SyncTarget = { readonly spaceID: SpaceID; readonly key: AccountKey };

/** How long to wait before asking an unreachable server again to confirm the session. */
const CONFIRM_RETRY = { baseMs: 5_000, maxMs: 60_000 };

/** Asking the server to confirm the session again once `timer` fires, after `failures` failures in a row, or not. */
type Confirming =
  | { readonly kind: "idle" }
  | {
      readonly kind: "waiting";
      readonly timer: ReturnType<typeof setTimeout>;
      readonly failures: number;
    };

/** The account once the server says who is signed in: `current`, or else the session this device saved ended, or there was none. */
function answeredAccount(
  current: User | null,
  saved: SavedSession | null,
): Exclude<AccountState, { kind: "unconfirmed" }> {
  if (current) return { kind: "signed-in", account: current };
  if (saved) return { kind: "ended", saved, unsynced: false };
  return { kind: "signed-out" };
}

function accountOf(state: AccountState): User | null {
  switch (state.kind) {
    case "signed-out":
      return null;
    case "signed-in":
      return state.account;
    case "unconfirmed":
      return state.saved?.account ?? null;
    case "ended":
      return state.saved.account;
    default:
      return absurd(state);
  }
}

function derive<K extends EncryptionState>(
  account: AccountState,
  encryption: Pick<OpenedEncryption<K, unknown>, "state" | "key">,
): Session<K> {
  switch (account.kind) {
    case "signed-out":
      return { kind: "signed-out" };
    case "ended":
      // Until the device knows whether changes are unsynced; without any, its data goes as on signing out.
      return account.unsynced
        ? { kind: "ended", account: account.saved.account }
        : { kind: "starting", account: account.saved.account };
    case "unconfirmed": {
      const saved = account.saved?.account ?? null;
      const { state } = encryption;
      // Offline, the device works as the saved account only once the provider can sync it.
      return saved && encryption.key && isChecked(state)
        ? { kind: "signed-in", account: saved, confirmed: false, encryption: state }
        : { kind: "starting", account: saved };
    }
    case "signed-in": {
      const { state } = encryption;
      return isChecked(state)
        ? { kind: "signed-in", account: account.account, confirmed: true, encryption: state }
        : { kind: "starting", account: account.account };
    }
    default:
      return absurd(account);
  }
}

const sameSession = (a: Session, b: Session) => JSON.stringify(a) === JSON.stringify(b);
const sameTarget = (a: SyncTarget | null, b: SyncTarget | null) =>
  a === b || (a !== null && b !== null && a.spaceID === b.spaceID && a.key.keyID === b.key.keyID);

/**
 * Opens the app's space on this device and starts its session: asks the
 * server who is signed in, opens the encryption provider for the account, and
 * syncs once the provider is ready. Rejects if the space cannot open.
 */
export async function openClient<
  const S extends Definitions,
  E extends Encryption = PassphraseEncryption,
>(options: ClientOptions<S, E>): Promise<Client<S, E>> {
  const { name, collections, epoch, fileCacheBytes } = options;
  const routes = relayBase(options.basePath);
  const names: StorageNames = {
    data: `${name}:data`,
    files: `${name}:files`,
    keys: `${name}:keys`,
    session: `${name}:session`,
    ...options.names,
  };
  const relay = options.relay ?? httpRelay({ url: routes, syncFiles: options.syncFiles });
  const accounts = options.accounts ?? httpAccountClient(routes);
  const sessionCache = options.session ?? localSessionCache(localStorage, names.session);
  // Asked while the space opens, so starting waits for one of them, not both. Handled once the space is open.
  const currentAccount = accounts.current();
  currentAccount.catch(() => {});
  const space = await openSpace({
    storage: options.storage ?? indexedDBStorage({ name: names.data }),
    blobs: options.blobs ?? indexedDBBlobs({ name: names.files }),
    relay,
    epoch,
    collections,
    fileCacheBytes,
  });
  const device = options.device ?? browserDevice(names, sessionCache, `${name}:reload`);

  let account: AccountState = { kind: "unconfirmed", saved: sessionCache.read() };
  let closed = false;
  const sessionListeners = listeners();

  // What each reaction last saw, so it runs only when its inputs change.
  let syncingWith: SyncTarget | null = null;
  // This device's data synced with another space than the target's; found by starting sync, kept until the target changes.
  let spaceMismatch = false;
  let otherAccountsData = false;
  let removingResetData = false;

  // The default is typed as the option's type, which an omitted option leaves as the passphrase provider.
  const provider = (options.encryption ?? passphraseEncryption()) as Encryption<
    StateOf<E>,
    ActionsOf<E>
  >;
  const encryption = provider.open({
    name,
    names,
    routes,
    device,
    reconfirm,
    signedIn: signedInIfCurrent,
  });
  const unsubscribeEncryption = encryption.subscribe(() => update());

  let session = derive(account, encryption);

  /** Reacts to the latest state, then tells listeners if the session changed. */
  function update() {
    if (closed) return;
    const current = accountOf(account);
    const confirmed = account.kind === "signed-in";
    encryption.setAccount(current?.userID ?? null, confirmed);
    syncOnChange(current);
    removeOtherAccountsData(confirmed);
    removeDataFromBeforeReset(confirmed);

    const next = derive(account, encryption);
    if (sameSession(next, session)) return;
    session = next;
    sessionListeners.notify();
  }

  /**
   * Syncs the account's space with the provider's key, restarting when either
   * changes. The relay refuses an ended session, so sync stops until the user
   * signs in again. Nothing syncs until the provider is ready.
   */
  function syncOnChange(current: User | null) {
    const { key } = encryption;
    const unchecked =
      account.kind === "signed-in" &&
      !encryption.confirmed &&
      current?.spaceID !== syncingWith?.spaceID;
    const target =
      current !== null && account.kind !== "ended" && key && !unchecked
        ? { spaceID: current.spaceID, key }
        : null;
    if (sameTarget(target, syncingWith)) return;
    syncingWith = target;
    spaceMismatch = false;
    space.stopSync();
    if (!target) return;
    space.startSync(target.key, target.spaceID).catch((error: unknown) => {
      if (syncingWith !== target) return;
      if (error instanceof SpaceMismatchError) {
        spaceMismatch = true;
        update();
        return;
      }
      console.error("Could not start syncing", error);
      // Starting again on the next change, such as the server confirming the session, rather than never.
      syncingWith = null;
    });
  }

  /**
   * Data that syncs with another account's space was left by a session that
   * ended without the device noticing. Only once the server confirms who is
   * signed in does it leave, as on signing out. A provider that knows whose
   * data it is, from the key the device holds, tells as soon as the session is
   * confirmed, before the user unlocks anything.
   */
  function removeOtherAccountsData(confirmed: boolean) {
    const { owner } = encryption;
    const others = confirmed && (owner === "other" || (spaceMismatch && owner !== "this"));
    if (others && !otherAccountsData)
      void device
        .resetLocalData()
        .catch((error: unknown) => console.error("Could not remove another account's data", error));
    otherAccountsData = others;
  }

  /**
   * This account's data from a space it left: its encryption was reset
   * elsewhere, which deleted everything synced, so this device's copy goes
   * too, keeping the session and the new key it just unlocked.
   */
  function removeDataFromBeforeReset(confirmed: boolean) {
    const elsewhere = confirmed && spaceMismatch && encryption.owner === "this";
    if (elsewhere && !removingResetData)
      void device
        .clearData()
        .catch((error: unknown) =>
          console.error("Could not remove data from before a reset", error),
        );
    removingResetData = elsewhere;
  }

  /**
   * Asks the server for the signed-in account again, since a new key moves it
   * to a new space. Keeps the account it has when the server cannot be reached.
   */
  async function reconfirm() {
    const current = await accounts.current().catch((error: unknown) => {
      console.warn("Could not reach the server to check the session", error);
      return null;
    });
    if (current) signedInIfCurrent(current);
  }

  /** Takes the server's word for the signed-in account, unless the session has moved on. */
  function signedInIfCurrent(current: User) {
    if (closed || account.kind !== "signed-in") return;
    if (current.userID !== account.account.userID) return;
    signedIn(current);
  }

  /** A session the server ended leaves its data as signing out does, unless that would lose unsynced changes. */
  async function checkEnded() {
    const unsynced = await space.hasPendingChanges().catch((error: unknown) => {
      console.error("Could not check for unsynced changes", error);
      return true;
    });
    if (closed || account.kind !== "ended") return;
    if (unsynced) {
      account = { ...account, unsynced: true };
      update();
    } else {
      await device
        .resetLocalData()
        .catch((error: unknown) =>
          console.error("Could not remove an ended session's data", error),
        );
    }
  }

  /**
   * Signs in as `user`, unless the device last worked as another account,
   * whose data then goes first, as on signing out. That data may be bound to
   * no space and the device may hold no key, so nothing else would tell it
   * is another account's.
   */
  async function signInAs(user: User, last: User | null) {
    if (last && last.userID !== user.userID) return device.resetLocalData();
    signedIn(user);
  }

  function signedIn(signedInAccount: User) {
    // Saved before anything syncs with the account, so a saved session marks every device that may hold its data.
    sessionCache.write({ account: signedInAccount });
    account = { kind: "signed-in", account: signedInAccount };
    update();
  }

  const actions: ClientActions = {
    requestCode: (email) => accounts.requestCode(email),
    async verifyCode(email, code) {
      const user = await accounts.verifyCode(email, code);
      await signInAs(user, accountOf(account));
    },
    hasUnsyncedChanges: () => space.hasPendingChanges(),
    async signOut() {
      await accounts.signOut();
      await device.resetLocalData();
    },
    removeLocalData: () => device.resetLocalData(),
  };

  // Unreachable: keep working as the saved account, whose space keeps retrying its sync, and ask again.
  let confirming: Confirming = { kind: "idle" };
  function confirm(asking: Promise<User | null>, failures: number) {
    confirming = { kind: "idle" };
    asking.then(
      (current) => {
        // Signing in meanwhile already settled the account.
        if (closed || account.kind !== "unconfirmed") return;
        const saved = sessionCache.read();
        const next = answeredAccount(current, saved);
        if (next.kind === "signed-in") {
          signInAs(next.account, saved?.account ?? null).catch((error: unknown) =>
            console.error("Could not remove another account's data", error),
          );
          return;
        }
        account = next;
        update();
        if (next.kind === "ended") void checkEnded();
      },
      (error: unknown) => {
        if (closed) return;
        if (!failures) console.warn("Could not reach the server to check the session", error);
        confirming = {
          kind: "waiting",
          timer: setTimeout(confirmAgain, retryDelayMs(failures, CONFIRM_RETRY)),
          failures: failures + 1,
        };
      },
    );
  }
  function confirmAgain() {
    if (confirming.kind !== "waiting") return;
    clearTimeout(confirming.timer);
    if (closed || account.kind !== "unconfirmed") {
      confirming = { kind: "idle" };
      return;
    }
    confirm(accounts.current(), confirming.failures);
  }
  globalThis.addEventListener?.("online", confirmAgain);
  confirm(currentAccount, 0);
  update();

  return {
    space,
    get session() {
      return session;
    },
    subscribe: sessionListeners.subscribe,
    actions,
    encryption: encryption.actions,
    async close() {
      if (closed) return;
      closed = true;
      if (confirming.kind === "waiting") clearTimeout(confirming.timer);
      globalThis.removeEventListener?.("online", confirmAgain);
      sessionListeners.clear();
      unsubscribeEncryption();
      encryption.close();
      device.close?.();
      await space.close();
    },
  };
}

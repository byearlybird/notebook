import type { AccountKey } from "./account-key";
import type { User } from "@byearlybird/starling-protocol/account";
import type { SpaceID } from "@byearlybird/starling-protocol/ids";
import { absurd, listeners } from "@studio/utils";
import type { Fetch } from "./http";
import { retryDelayMs } from "./retry";
import { httpAccountClient, localSessionCache } from "./accounts";
import type { AccountClient, SavedSession, SessionCache } from "./accounts";
import { webviewDevice } from "./device";
import type { Device, StorageNames } from "./device";
import { httpKeyClient, indexedDBDeviceKeys } from "./keys";
import type { DeviceKeys, KeyClient } from "./keys";
import { openPassphrase } from "./passphrase";
import type { OpenedPassphrase, PassphraseActions, PassphraseState } from "./passphrase";

// Who one device works as (docs/decisions/starling-packages.md): the account signed in, and
// whether the device holds its key, unlocked with the user's passphrase
// (docs/decisions/encryption.md). The session knows no database. It tells the app's data, a
// `SessionData`, when to sync and with what, and removes it when it is not the account's:
// local data only ever belongs to the account signed in, or to no account.

/** Who this device works as, and whether it can sync. */
export type Session =
  /** Finding out: the server has not confirmed a session, or the device is still checking its key. `account` is the one this device last saw, if any. */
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
   * The device works as `account`. Its data syncs once `encryption` is
   * `ready`; its other kinds say what the key needs first, such as a
   * passphrase. `confirmed` is false while the server has not confirmed the
   * session, such as offline.
   */
  | {
      readonly kind: "signed-in";
      readonly account: User;
      readonly confirmed: boolean;
      readonly encryption: PassphraseState;
    };

export type ClientActions = {
  /** Emails a sign-in code. */
  requestCode: (email: string) => Promise<void>;
  /** Signs in with the emailed code. What this device made before signing in joins the account. */
  verifyCode: (email: string, code: string) => Promise<void>;
  /** Whether this device holds changes the server has not received, which signing out or removing local data loses. */
  hasUnsyncedChanges: () => Promise<boolean>;
  /** Ends the session, then deletes this device's data and reloads; what synced stays in the account. */
  signOut: () => Promise<void>;
  /**
   * Deletes the account on the server, with everything it synced in every app and its sessions on
   * every device, then deletes this device's data and reloads. Rejects, changing nothing here,
   * when the server refuses or cannot be reached.
   */
  deleteAccount: () => Promise<void>;
  /** Deletes this device's data and reloads, such as what an `ended` session left. */
  removeLocalData: () => Promise<void>;
};

/** This device's data already syncs with another space, so it never syncs with this one. */
export class SpaceMismatchError extends Error {
  readonly boundSpaceID: SpaceID;
  readonly spaceID: SpaceID;

  constructor(boundSpaceID: SpaceID, spaceID: SpaceID) {
    super(`This database syncs with space ${boundSpaceID}, not ${spaceID}`);
    this.boundSpaceID = boundSpaceID;
    this.spaceID = spaceID;
    this.name = "SpaceMismatchError";
  }
}

/**
 * The app's data, as the session drives it: the apps give their StarlingDB file
 * (`accountData` in `@studio/app`).
 */
export type SessionData = {
  /**
   * Syncs in the background as the account, in its space `spaceID`, with everything encrypted
   * with `key`, and resolves once it has started. Rejects with a `SpaceMismatchError` if this
   * device's data synced with another space, which then never syncs here.
   */
  startSync(key: AccountKey, spaceID: SpaceID): Promise<void>;
  /** Whether this device holds changes the server has not received, which removing its data would lose. */
  hasPendingChanges(): Promise<boolean>;
  /**
   * Calls back with the error each time the server refuses a sync because the session ended,
   * which is how a device that stays open learns of it. Returns a function that stops it.
   */
  onSessionRefused(listener: (error: unknown) => void): () => void;
  /** Deletes this device's records, such as on signing out. The session then reloads the page. */
  delete(): Promise<void>;
};

export type SessionOptions = {
  /** Names what the app keeps on the device besides its records, as `<name>:keys` and `<name>:session`. */
  name: string;
  data: SessionData;
  /** Other names for what the app keeps on the device, such as names an app used before. */
  names?: Partial<StorageNames>;
  /**
   * The server: where its routes are, and the app shell's `fetch`, such as the one from Tauri's
   * HTTP plugin, which keeps the session cookie; see `Fetch`.
   */
  server: { url: string | URL; fetch: Fetch };
  // Each part below defaults to the webview's, named after `name`, or to the server's routes. Tests replace them.
  accounts?: AccountClient;
  session?: SessionCache;
  device?: Device;
  keys?: KeyClient;
  deviceKeys?: DeviceKeys;
};

/** A session as `openSession` gives it. */
export type OpenedSession = {
  readonly session: Session;
  /** Calls back whenever `session` changes. */
  subscribe: (listener: () => void) => () => void;
  readonly actions: ClientActions;
  /** The passphrase's actions, such as `unlock`. */
  readonly encryption: PassphraseActions;
  /** Stops driving the data and asking the server. The data is the caller's to close. */
  close(): void;
};

type AccountState =
  /** The server has not confirmed a session yet, or cannot be reached: the device works as the session it last saved, if any. */
  | { readonly kind: "unconfirmed"; readonly saved: SavedSession | null }
  | { readonly kind: "signed-out" }
  /** The server ended the session this device saved; `unsynced` once it is known to have left changes that have not synced. */
  | { readonly kind: "ended"; readonly saved: SavedSession; readonly unsynced: boolean }
  | { readonly kind: "signed-in"; readonly account: User };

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

function derive(
  account: AccountState,
  encryption: Pick<OpenedPassphrase, "state" | "key">,
): Session {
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
      // Offline, the device works as the saved account only once it holds a key to sync with.
      return saved && encryption.key && state.kind !== "checking"
        ? { kind: "signed-in", account: saved, confirmed: false, encryption: state }
        : { kind: "starting", account: saved };
    }
    case "signed-in": {
      const { state } = encryption;
      return state.kind !== "checking"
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
 * Starts the session of the app whose data is `options.data`: asks the server who is signed
 * in, checks this device's key for the account, and syncs the data once it holds it.
 */
export function openSession(options: SessionOptions): OpenedSession {
  const { name, data, server } = options;
  const routes = new URL(server.url);
  const names: StorageNames = {
    keys: `${name}:keys`,
    session: `${name}:session`,
    ...options.names,
  };
  const accounts = options.accounts ?? httpAccountClient(routes, server.fetch);
  const sessionCache = options.session ?? localSessionCache(localStorage, names.session);
  const device = options.device ?? webviewDevice(names, data, sessionCache);

  let account: AccountState = { kind: "unconfirmed", saved: sessionCache.read() };
  let closed = false;
  const sessionListeners = listeners();

  // What each reaction last saw, so it runs only when its inputs change.
  let syncingWith: SyncTarget | null = null;
  // This device's data synced with another space than the target's; found by starting sync, kept until the target changes.
  let spaceMismatch = false;
  let otherAccountsData = false;
  let removingResetData = false;

  const encryption = openPassphrase({
    device,
    reconfirm,
    signedIn: signedInIfCurrent,
    keys: options.keys ?? httpKeyClient(routes, server.fetch),
    deviceKeys: options.deviceKeys ?? indexedDBDeviceKeys(names.keys),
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
   * Starts syncing the account's data with the account's key, once the device holds the
   * key. Nothing here stops it: the server refuses an ended session and a key that was
   * reset, and the data leaves the device on signing out.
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
    if (!target) return;
    data.startSync(target.key, target.spaceID).catch((error: unknown) => {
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
   * signed in does it leave, as on signing out. The key the device holds tells
   * whose data it is as soon as the session is confirmed, before the user
   * unlocks anything.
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
   * to a new space, and a session can end while the app is open. Keeps the
   * account it has when the server cannot be reached.
   */
  async function reconfirm() {
    let current: User | null;
    try {
      current = await accounts.current();
    } catch (error) {
      console.warn("Could not reach the server to check the session", error);
      return;
    }
    if (current) signedInIfCurrent(current);
    else sessionEnded();
  }

  /** The server no longer knows the session this device was confirmed with: it ended, as one found ended at the start. */
  function sessionEnded() {
    if (closed || account.kind !== "signed-in") return;
    account = { kind: "ended", saved: { account: account.account }, unsynced: false };
    update();
    void checkEnded();
  }

  // Each refusal asks the server who is signed in once, rather than retrying a sync that cannot
  // succeed: the data may tell of the same refusal again.
  let askedAbout: unknown;
  const unsubscribeRefused = data.onSessionRefused((error) => {
    if (error === askedAbout || account.kind !== "signed-in") return;
    askedAbout = error;
    void reconfirm();
  });

  /** Takes the server's word for the signed-in account, unless the session has moved on. */
  function signedInIfCurrent(current: User) {
    if (closed || account.kind !== "signed-in") return;
    if (current.userID !== account.account.userID) return;
    signedIn(current);
  }

  /** A session the server ended leaves its data as signing out does, unless that would lose unsynced changes. */
  async function checkEnded() {
    const unsynced = await data.hasPendingChanges().catch((error: unknown) => {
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
    hasUnsyncedChanges: () => data.hasPendingChanges(),
    async signOut() {
      await accounts.signOut();
      await device.resetLocalData();
    },
    async deleteAccount() {
      await accounts.deleteAccount();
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
  confirm(accounts.current(), 0);
  update();

  return {
    get session() {
      return session;
    },
    subscribe: sessionListeners.subscribe,
    actions,
    encryption: encryption.actions,
    close() {
      if (closed) return;
      closed = true;
      if (confirming.kind === "waiting") clearTimeout(confirming.timer);
      globalThis.removeEventListener?.("online", confirmAgain);
      sessionListeners.clear();
      unsubscribeEncryption();
      unsubscribeRefused();
      encryption.close();
    },
  };
}

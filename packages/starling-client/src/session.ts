import { changePassphrase, createAccountKey, unlockAccountKey } from "./account-key";
import type { AccountKey, KeyBundle } from "./account-key";
import type { User } from "@studio/contract";
import { ORPCError } from "@studio/contract/client";
import type { ApiClient } from "@studio/contract/client";
import type { KeyID, SpaceID } from "@studio/contract/ids";
import { absurd, listeners } from "@studio/utils";
import { retryDelayMs } from "./retry";
import { httpAccountClient } from "./accounts";
import type { AccountClient } from "./accounts";
import type { Binding, BindingStore } from "./binding";
import type { Device } from "./device";
import { httpKeyClient } from "./keys";
import type { KeyClient } from "./keys";
import { reconcile } from "./reconcile";
import type { DataAction, Server, SyncTarget } from "./reconcile";

// The session knows no database: it drives the app's data through `SessionData`. Local data only
// ever belongs to the account signed in, or to no account. What it shows and does is `reconcile`'s
// verdict; everything here gathers that function's inputs and carries the verdict out.

export type PassphraseState =
  | { readonly kind: "ready" }
  | { readonly kind: "needs-passphrase" }
  /**
   * `resetElsewhere` means another device reset the key, which deleted everything synced; unlocking
   * then removes this device's data too.
   */
  | { readonly kind: "locked"; readonly resetElsewhere: boolean }
  /** The device holds no key and the server cannot be reached to unlock one. */
  | { readonly kind: "unavailable" };

export type Session =
  /**
   * The server has not confirmed a session, or the device is still checking its key. `account` is
   * the one this device last saw, if any.
   */
  | { readonly kind: "starting"; readonly account: User | null }
  | { readonly kind: "signed-out" }
  /**
   * The server ended the session before some changes synced. The device keeps working as `account`,
   * without syncing, until the user signs in again or removes the data.
   */
  | { readonly kind: "ended"; readonly account: User }
  /**
   * Data syncs once `encryption` is `ready`. `confirmed` is false while the server has not
   * confirmed the session, such as offline.
   */
  | {
      readonly kind: "signed-in";
      readonly account: User;
      readonly confirmed: boolean;
      readonly encryption: PassphraseState;
    };

export type ClientActions = {
  hasUnsyncedChanges: () => Promise<boolean>;
  /** Deletes this device's data and reloads; what synced stays in the account. */
  signOut: () => Promise<void>;
  /**
   * Deletes this device's data and reloads. Rejects, changing nothing here, when the server refuses
   * or cannot be reached.
   */
  deleteAccount: () => Promise<void>;
  removeLocalData: () => Promise<void>;
};

export type PassphraseActions = {
  /**
   * In `needs-passphrase`. Rejects with a RangeError for a passphrase shorter than
   * MIN_PASSPHRASE_LENGTH.
   */
  setUpPassphrase: (passphrase: string) => Promise<void>;
  /** In `locked`. Rejects with WrongPassphraseError. */
  unlock: (passphrase: string) => Promise<void>;
  /**
   * In `locked`, when the passphrase is forgotten. The server deletes everything synced, on every
   * device, and this device deletes its data and reloads.
   */
  resetPassphrase: (passphrase: string) => Promise<void>;
  /** In `ready`. The key stays the same, so nothing synced changes. */
  changePassphrase: (currentPassphrase: string, newPassphrase: string) => Promise<void>;
};

export type SessionData = {
  /** Resolves once sync has started. */
  startSync(key: AccountKey, spaceID: SpaceID): Promise<void>;
  hasPendingChanges(): Promise<boolean>;
  /**
   * Called each time the server refuses a sync because the session ended, which is how a device
   * that stays open learns of it.
   */
  onSessionRefused(listener: (error: unknown) => void): () => void;
  delete(): Promise<void>;
};

export type SessionOptions = {
  data: SessionData;
  /** Shared with the data, which binds it to a space. */
  binding: BindingStore;
  device: Device;
  api: ApiClient;
  // The parts below default to the server's. Tests replace them.
  accounts?: AccountClient;
  keys?: KeyClient;
};

export type OpenedSession = {
  readonly session: Session;
  subscribe: (listener: () => void) => () => void;
  /**
   * For sign-in to call once the server has set the user's session. What this device made before
   * joins the account, unless it holds another account's data, which leaves first.
   */
  signedInAs: (user: User) => Promise<void>;
  readonly actions: ClientActions;
  readonly encryption: PassphraseActions;
  /** The data is the caller's to close. */
  close(): void;
};

const RETRY = { baseMs: 5_000, maxMs: 60_000 };

const logFailure = (what: string) => (error: unknown) => console.error(`Could not ${what}`, error);

/** Who is signed in and, if anyone, the account's key bundle: asked together, as one answer. */
async function askServer(accounts: AccountClient, keys: KeyClient): Promise<Server> {
  const [current, bundle] = await Promise.allSettled([accounts.current(), keys.read()]);
  if (current.status === "rejected") {
    console.warn("Could not reach the server to check the session", current.reason);
    return { kind: "unknown" };
  }
  const account = current.value;
  if (!account) return { kind: "signed-out" };
  if (bundle.status === "fulfilled") return { kind: "signed-in", account, bundle: bundle.value };
  console.warn("Could not read the account's key", bundle.reason);
  // Refused, the session ended between the two requests.
  const refused = bundle.reason instanceof ORPCError && bundle.reason.status === 401;
  return refused ? { kind: "signed-out" } : { kind: "signed-in", account, bundle: "unreachable" };
}

const sameSession = (a: Session, b: Session) => JSON.stringify(a) === JSON.stringify(b);
const sameTarget = (a: SyncTarget | null, b: SyncTarget | null) =>
  a === b || (a !== null && b !== null && a.spaceID === b.spaceID && a.key.keyID === b.key.keyID);

export function openSession(options: SessionOptions): OpenedSession {
  const { data, binding, device, api } = options;
  const accounts = options.accounts ?? httpAccountClient(api);
  const keys = options.keys ?? httpKeyClient(api);

  // `reconcile`'s inputs.
  let bound: Binding | null | undefined;
  let server: Server = { kind: "unknown" };
  let pending: boolean | undefined;

  let closed = false;
  // Raised by each change to `server`, so an answer to an earlier question is dropped.
  let asked = 0;
  let failures = 0;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let syncingWith: SyncTarget | null = null;
  let carriedOut: DataAction = "keep";
  const sessionListeners = listeners();
  let session = reconcile(bound, server, pending).session;

  function update() {
    if (closed) return;
    if (server.kind === "signed-out" && bound && pending === undefined) askPending(server);
    const verdict = reconcile(bound, server, pending);
    syncWith(verdict.sync);
    carryOut(verdict.data);
    if (sameSession(verdict.session, session)) return;
    session = verdict.session;
    sessionListeners.notify();
  }

  const unsubscribeBinding = binding.subscribe((next) => {
    bound = next;
    update();
  });
  binding.read().then((saved) => {
    // An update on this page may have answered first, and more recently.
    if (bound !== undefined) return;
    bound = saved;
    update();
  }, logFailure("read whose data this device holds"));

  function hear(next: Server) {
    asked++;
    server = next;
    pending = undefined;
    update();
  }

  // Asked once per answer from the server, and only once the device knows it holds data.
  let pendingAskedFor: Server | undefined;
  function askPending(signedOut: Server) {
    if (pendingAskedFor === signedOut) return;
    pendingAskedFor = signedOut;
    void data
      .hasPendingChanges()
      .catch((error: unknown) => {
        logFailure("check for unsynced changes")(error);
        return true;
      })
      .then((answer) => {
        if (server !== signedOut) return;
        pending = answer;
        update();
      });
  }

  function syncWith(target: SyncTarget | null) {
    if (sameTarget(target, syncingWith)) return;
    syncingWith = target;
    if (!target) return;
    data.startSync(target.key, target.spaceID).catch((error: unknown) => {
      logFailure("start syncing")(error);
      // Starting again on the next change rather than never.
      if (syncingWith === target) syncingWith = null;
    });
  }

  /** Each action runs once, when the verdict turns to it, and reloads the app. */
  function carryOut(action: DataAction) {
    if (action === carriedOut) return;
    carriedOut = action;
    switch (action) {
      case "keep":
        return;
      case "wipe":
        void device.resetLocalData().catch(logFailure("remove the data"));
        return;
      case "clear":
        void device.clearData().catch(logFailure("remove data from before a reset"));
        return;
      default:
        return absurd(action);
    }
  }

  /**
   * Saved before anything syncs with the account, so every device that may hold its data is bound
   * to it. A binding stays as it is: its account goes with its key, and another account's data
   * leaves.
   */
  async function bind(account: User) {
    await binding.update((saved) => saved ?? { account, key: null, spaceID: null });
  }

  async function check() {
    const question = ++asked;
    clearTimeout(retry);
    retry = undefined;
    const answer = await askServer(accounts, keys);
    if (closed || question !== asked) return;
    const reached =
      answer.kind !== "unknown" &&
      !(answer.kind === "signed-in" && answer.bundle === "unreachable");
    if (reached) failures = 0;
    else retry = setTimeout(() => void check(), retryDelayMs(failures++, RETRY));
    if (answer.kind === "unknown") return;
    hear(answer);
    if (answer.kind === "signed-in") await bind(answer.account);
  }

  function checkAgainNow() {
    if (retry !== undefined) void check();
  }
  globalThis.addEventListener?.("online", checkAgainNow);

  // Each refusal asks the server once, rather than retrying a sync that cannot succeed: the data
  // may tell of the same refusal again.
  let askedAbout: unknown;
  const unsubscribeRefused = data.onSessionRefused((error) => {
    if (error === askedAbout || server.kind !== "signed-in") return;
    askedAbout = error;
    void check();
  });

  async function signInAs(user: User) {
    const last = (await binding.read())?.account;
    // Another account's data goes first, as on signing out.
    if (last && last.userID !== user.userID) return device.resetLocalData();
    // The server's last answer goes first, so the new binding never meets a signed-out answer.
    hear({ kind: "unknown" });
    await bind(user);
    void check();
  }

  /** The server's answer, while the session shows `encryption` of `kind`. */
  function signedInWith(kind: PassphraseState["kind"], problem: string) {
    if (server.kind !== "signed-in") throw new Error("Sign in first");
    if (session.kind !== "signed-in" || session.encryption.kind !== kind) throw new Error(problem);
    return server;
  }

  function lockedBundle(problem: string): { account: User; bundle: KeyBundle } {
    const { account, bundle } = signedInWith("locked", problem);
    if (bundle === null || bundle === "unreachable") throw new Error("Locked without a bundle");
    return { account, bundle };
  }

  async function saveBundle(bundle: KeyBundle, replaces: KeyID | null): Promise<User> {
    try {
      return await keys.save(bundle, replaces);
    } catch (error) {
      if (error instanceof ORPCError && error.code === "KEY_CONFLICT") void check();
      throw error;
    }
  }

  /** Keeps `key` on this device, with the account as the server saved it. */
  async function keepKey(account: User, key: AccountKey) {
    await binding.update((saved) =>
      saved?.account.userID === account.userID ? { ...saved, account, key } : saved,
    );
  }

  const encryption: PassphraseActions = {
    async setUpPassphrase(passphrase) {
      const { account } = signedInWith("needs-passphrase", "This account already has a passphrase");
      const created = await createAccountKey(passphrase, account.userID);
      const saved = await saveBundle(created.bundle, null);
      await keepKey(saved, created.key);
      hear({ kind: "signed-in", account: saved, bundle: created.bundle });
    },
    async unlock(passphrase) {
      const { account, bundle } = lockedBundle("There is no passphrase to unlock");
      await keepKey(account, await unlockAccountKey(bundle, passphrase, account.userID));
    },
    async resetPassphrase(passphrase) {
      const { account, bundle } = lockedBundle("There is no passphrase to reset");
      const created = await createAccountKey(passphrase, account.userID);
      const saved = await saveBundle(created.bundle, bundle.keyID);
      // The new key stays, so the reloaded app syncs the account's new, empty space.
      await keepKey(saved, created.key);
      await device.clearData();
    },
    async changePassphrase(currentPassphrase, newPassphrase) {
      const { account } = signedInWith("ready", "This account has no passphrase yet");
      const bundle = await keys.read();
      if (!bundle) throw new Error("This account has no passphrase yet");
      const changed = await changePassphrase(bundle, {
        userID: account.userID,
        currentPassphrase,
        newPassphrase,
      });
      const saved = await saveBundle(changed, bundle.keyID);
      hear({ kind: "signed-in", account: saved, bundle: changed });
    },
  };

  const actions: ClientActions = {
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

  void check();

  return {
    get session() {
      return session;
    },
    subscribe: sessionListeners.subscribe,
    signedInAs: signInAs,
    actions,
    encryption,
    close() {
      if (closed) return;
      closed = true;
      clearTimeout(retry);
      globalThis.removeEventListener?.("online", checkAgainNow);
      sessionListeners.clear();
      unsubscribeRefused();
      unsubscribeBinding();
    },
  };
}

import { absurd, listeners } from "@studio/utils";
import type { KeyID } from "@byearlybird/starling-protocol/ids";
import { changePassphrase, createAccountKey, unlockAccountKey } from "./db/encryption";
import type { AccountKey, KeyBundle } from "./db/encryption";
import { retryDelayMs } from "./db/retry";
import type { User } from "@byearlybird/starling-protocol/account";
import type { Device } from "./device";
import { isSessionRefused } from "./db/http";
import { KeyConflictError } from "./keys";
import type { DeviceKey, DeviceKeys, KeyClient } from "./keys";

// End-to-end encryption with a passphrase (docs/decisions/encryption.md): the account's
// key encrypts everything that syncs, the server holds it only wrapped with the
// user's passphrase, and each device unlocks it once. Nothing syncs until it has.

/** The account's encryption on a signed-in device: whether it holds the key, and what it needs first if not. */
export type PassphraseState =
  /** The device holds the account's key and the space syncs with it. */
  | { readonly kind: "ready" }
  /** The account has no key yet: the user chooses a passphrase, with `setUpPassphrase`. */
  | { readonly kind: "needs-passphrase" }
  /**
   * The account has a key this device does not hold: the user enters its
   * passphrase, with `unlock`, or starts over, with `resetPassphrase`.
   * `resetElsewhere` means another device reset it, which deleted everything
   * synced; unlocking then removes this device's data too.
   */
  | { readonly kind: "locked"; readonly resetElsewhere: boolean }
  /** The device holds no key and the server cannot be reached to unlock one. */
  | { readonly kind: "unavailable" };

export type PassphraseActions = {
  /** Makes the account's first key, in `needs-passphrase`. Rejects with a RangeError for a passphrase shorter than MIN_PASSPHRASE_LENGTH. */
  setUpPassphrase: (passphrase: string) => Promise<void>;
  /** Unlocks the account's key on this device, in `locked`. Rejects with WrongPassphraseError. */
  unlock: (passphrase: string) => Promise<void>;
  /**
   * Starts over with a new key, in `locked`, when the passphrase is forgotten:
   * the server deletes everything synced, on every device, and this device
   * deletes its data and reloads into the account's new, empty space.
   */
  resetPassphrase: (passphrase: string) => Promise<void>;
  /** Changes the passphrase, in `ready`. The key stays the same, so nothing synced changes. */
  changePassphrase: (currentPassphrase: string, newPassphrase: string) => Promise<void>;
};

/** Whose data this device holds, as far as the key it kept tells: the signed-in account's, another account's, or it cannot tell. */
export type DataOwner = "this" | "other" | "unknown";

/** What the session gives the passphrase when it opens. */
export type PassphraseContext = {
  /** The app's `name`, which names the channel tabs tell each other of key changes on. */
  name: string;
  device: Device;
  keys: KeyClient;
  deviceKeys: DeviceKeys;
  /** Asks the server for the signed-in account again, such as after a key change moved it to a new space or the server refused the session, and resolves once the session has its answer. */
  reconfirm(): Promise<void>;
  /** Takes the account as the server saved it, in answer to saving a key, when it is still the one signed in. */
  signedIn(account: User): void;
};

/** The account's key on this device, following its session. */
export type OpenedPassphrase = {
  /** `checking` while it finds out, which the session shows as `starting`. */
  readonly state: PassphraseState | { readonly kind: "checking" };
  readonly actions: PassphraseActions;
  /** The account's key, which the space syncs with, once `state` is `ready`; null until then. */
  readonly key: AccountKey | null;
  /**
   * Whether `key` was checked against the server since the session was
   * confirmed. Until it is, such as offline, the key may be another account's
   * or one replaced elsewhere, so it syncs no space but the one it already did.
   */
  readonly confirmed: boolean;
  readonly owner: DataOwner;
  /** Calls back whenever anything above changes. */
  subscribe(listener: () => void): () => void;
  /** Told who the device works as, null when signed out, and whether the server confirmed it; called whenever either changes. */
  setAccount(userID: string | null, confirmed: boolean): void;
  close(): void;
};

/** What a device knows of its key for the account: still reading, held and unlocked, or none. */
type KeyState =
  | { readonly kind: "checking" }
  | { readonly kind: "unlocked"; readonly key: AccountKey }
  | { readonly kind: "setup" }
  | { readonly kind: "locked"; readonly bundle: KeyBundle }
  | { readonly kind: "unavailable" };

/** What a key check learned of the server's copy of the account's key. */
type ServerKey =
  /** The session is unconfirmed, so the server was not asked. */
  | { readonly kind: "not-asked" }
  | { readonly kind: "unreachable" }
  /** The server refused the session, which may have ended since it was confirmed. */
  | { readonly kind: "refused" }
  | { readonly kind: "none" }
  | { readonly kind: "bundle"; readonly bundle: KeyBundle };

/**
 * Whose key this device held when it last checked. A device's data and key
 * are deleted together, so data that synced belongs to whoever's key the device holds.
 */
function ownerOf(stored: DeviceKey | null, userID: string): DataOwner {
  if (stored === null) return "unknown";
  return stored.userID === userID ? "this" : "other";
}

/** The key state a check finds, from the server's copy and this device's key for the account, if it holds one. */
function keyStateFor(server: ServerKey, own: AccountKey | null): KeyState {
  switch (server.kind) {
    // Without the server's copy, the device's own key is all there is.
    case "not-asked":
      return own ? { kind: "unlocked", key: own } : { kind: "checking" };
    case "unreachable":
    case "refused":
      return own ? { kind: "unlocked", key: own } : { kind: "unavailable" };
    case "none":
      return { kind: "setup" };
    case "bundle":
      return own?.keyID === server.bundle.keyID
        ? { kind: "unlocked", key: own }
        : { kind: "locked", bundle: server.bundle };
    default:
      return absurd(server);
  }
}

async function readServerKey(keys: KeyClient): Promise<ServerKey> {
  try {
    const bundle = await keys.read();
    return bundle ? { kind: "bundle", bundle } : { kind: "none" };
  } catch (error) {
    console.warn("Could not read the account's key", error);
    return isSessionRefused(error) ? { kind: "refused" } : { kind: "unreachable" };
  }
}

function stateOf(key: KeyState, owner: DataOwner): OpenedPassphrase["state"] {
  switch (key.kind) {
    case "checking":
      return { kind: "checking" };
    case "unlocked":
      return { kind: "ready" };
    case "setup":
      return { kind: "needs-passphrase" };
    case "locked":
      return { kind: "locked", resetElsewhere: owner === "this" };
    case "unavailable":
      return { kind: "unavailable" };
    default:
      return absurd(key);
  }
}

/** How long a confirmed session whose key check could not reach the server waits to check again. */
const CHECK_RETRY = { baseMs: 5_000, maxMs: 60_000 };

/**
 * Opens the account's key on this device, unlocked by a passphrase. A signed-in
 * device checks its key against the server's bundle before syncing, so a key
 * reset on another device never syncs; offline, it syncs with the key it holds.
 * Tabs that unlock or reset tell the others, over a `BroadcastChannel` named `<name>:keys`.
 */
export function openPassphrase(context: PassphraseContext): OpenedPassphrase {
  const { name, device, keys, deviceKeys } = context;

  let key: KeyState = { kind: "checking" };
  // Found by each key check and kept until the next, so unlocking a key here does not make another account's data this one's.
  let owner: DataOwner = "unknown";
  // Whether the key was checked since the server confirmed the session.
  let confirmed = false;
  // Raised to check the key again, such as after another tab unlocked or reset it.
  let keyVersion = 0;
  let generation = 0;
  let lastInput: string | undefined;
  let account: { userID: string; confirmed: boolean } | null = null;
  let closed = false;
  const stateListeners = listeners();
  // A check of a confirmed session that could not reach the server runs again when this fires, or once the browser is online.
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let failedChecks = 0;
  const checkAgain = () => {
    if (retryTimer === undefined) return;
    clearTimeout(retryTimer);
    retryTimer = undefined;
    refresh();
  };
  globalThis.addEventListener?.("online", checkAgain);

  // Tabs share the device's key, so one that unlocks or resets tells the others to look again.
  // A channel does not hear its own messages, so this one posts on the one it listens with.
  const keyChannel =
    typeof BroadcastChannel === "function" ? new BroadcastChannel(`${name}:keys`) : undefined;
  if (keyChannel) keyChannel.onmessage = () => void context.reconfirm().then(refresh);

  function notify() {
    if (!closed) stateListeners.notify();
  }

  function setKey(next: KeyState) {
    key = next;
    notify();
  }

  /**
   * Finds this device's key for the account. A confirmed session checks it
   * against the server's bundle before unlocking; an unconfirmed one, such
   * as offline, uses the key the device holds.
   */
  async function checkKey(run: number, userID: string | null, isConfirmed: boolean) {
    const stillCurrent = () => !closed && run === generation;
    if (userID === null) {
      setKey({ kind: "checking" });
      return;
    }
    // Both reads at once; the device's key is used first, since it says whose data this is before the server answers.
    const reading: Promise<ServerKey> = isConfirmed
      ? readServerKey(keys)
      : Promise.resolve({ kind: "not-asked" });
    const stored = await deviceKeys.read().catch((error: unknown) => {
      console.error("Could not read this device's key", error);
      return null;
    });
    if (!stillCurrent()) return;
    owner = ownerOf(stored, userID);
    notify();
    const server = await reading;
    if (!stillCurrent()) return;
    // A key the server could not be asked about is unchecked, as offline, until a later check reaches it.
    const reached = server.kind !== "unreachable" && server.kind !== "refused";
    // The session finds out whether it ended; if so, it tells this through `setAccount`, which checks again.
    if (server.kind === "refused") void context.reconfirm();
    confirmed = isConfirmed && reached;
    if (!reached) {
      retryTimer = setTimeout(checkAgain, retryDelayMs(failedChecks, CHECK_RETRY));
      failedChecks++;
    } else failedChecks = 0;
    setKey(keyStateFor(server, stored?.userID === userID ? stored.key : null));
  }

  /** Reads the server's bundle again, such as after another device saved one. */
  function refresh() {
    keyVersion++;
    check();
  }

  function check() {
    if (closed) return;
    const input = JSON.stringify([
      account?.userID ?? null,
      account?.confirmed ?? false,
      keyVersion,
    ]);
    if (input === lastInput) return;
    lastInput = input;
    confirmed = false;
    clearTimeout(retryTimer);
    retryTimer = undefined;
    void checkKey(++generation, account?.userID ?? null, account?.confirmed ?? false);
  }

  function signedInUserID(): string {
    if (!account?.confirmed) throw new Error("Sign in first");
    return account.userID;
  }

  /** Keeps the key on this device and unlocks with it, and tells the other tabs. */
  async function keep(userID: string, found: AccountKey) {
    await deviceKeys.write({ userID, key: found });
    await context.reconfirm();
    confirmed = true;
    setKey({ kind: "unlocked", key: found });
    keyChannel?.postMessage("changed");
  }

  /**
   * Saves a new bundle and takes the account as saved, since a new key
   * moves it to a new space. A conflict means another device saved one, so the device reads it again.
   */
  async function saveBundle(bundle: KeyBundle, replaces: KeyID | null) {
    try {
      context.signedIn(await keys.save(bundle, replaces));
    } catch (error) {
      if (error instanceof KeyConflictError) refresh();
      throw error;
    }
  }

  const actions: PassphraseActions = {
    async setUpPassphrase(passphrase) {
      const userID = signedInUserID();
      if (key.kind !== "setup") throw new Error("This account already has a passphrase");
      const created = await createAccountKey(passphrase, userID);
      await saveBundle(created.bundle, null);
      await keep(userID, created.key);
    },
    async unlock(passphrase) {
      const userID = signedInUserID();
      if (key.kind !== "locked") throw new Error("There is no passphrase to unlock");
      await keep(userID, await unlockAccountKey(key.bundle, passphrase, userID));
    },
    async resetPassphrase(passphrase) {
      const userID = signedInUserID();
      if (key.kind !== "locked") throw new Error("There is no passphrase to reset");
      const { keyID } = key.bundle;
      const created = await createAccountKey(passphrase, userID);
      await saveBundle(created.bundle, keyID);
      // The new key stays, so the reloaded app syncs the account's new, empty space. Other tabs are not told:
      // they reload with this one, and would otherwise sync the old data with the new key until then.
      await deviceKeys.write({ userID, key: created.key });
      await device.clearData();
    },
    async changePassphrase(currentPassphrase, newPassphrase) {
      const userID = signedInUserID();
      const bundle = await keys.read();
      if (!bundle) throw new Error("This account has no passphrase yet");
      await saveBundle(
        await changePassphrase(bundle, { userID, currentPassphrase, newPassphrase }),
        bundle.keyID,
      );
    },
  };

  return {
    get state() {
      return stateOf(key, owner);
    },
    actions,
    get key() {
      return key.kind === "unlocked" ? key.key : null;
    },
    get confirmed() {
      return confirmed;
    },
    get owner() {
      return owner;
    },
    subscribe: stateListeners.subscribe,
    setAccount(userID, isConfirmed) {
      account = userID === null ? null : { userID, confirmed: isConfirmed };
      check();
    },
    close() {
      closed = true;
      stateListeners.clear();
      clearTimeout(retryTimer);
      globalThis.removeEventListener?.("online", checkAgain);
      keyChannel?.close();
    },
  };
}

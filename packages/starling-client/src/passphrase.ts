import { absurd } from "@studio/utils";
import type { KeyID } from "@byearlybird/starling-protocol/ids";
import { changePassphrase, createAccountKey, unlockAccountKey } from "./db/encryption";
import type { AccountKey, KeyBundle } from "./db/encryption";
import type { DataOwner, Encryption, EncryptionState, OpenedEncryption } from "./encryption";
import { httpKeyClient, indexedDBDeviceKeys, KeyConflictError } from "./keys";
import type { DeviceKey, DeviceKeys, KeyClient } from "./keys";

// End-to-end encryption with a passphrase (docs/decisions/encryption.md): the account's
// key encrypts everything that syncs, the server holds it only wrapped with the
// user's passphrase, and each device unlocks it once. Nothing syncs until it has.

/** The account's encryption on this device, beyond `checking` and `ready`. */
export type PassphraseState =
  | { readonly kind: "checking" }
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

export type PassphraseEncryption = Encryption<PassphraseState, PassphraseActions>;

export type PassphraseOptions = {
  // Each part defaults to the server's `keys` route and the browser's IndexedDB, named after the app. Tests replace them.
  keys?: KeyClient;
  deviceKeys?: DeviceKeys;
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
    return { kind: "unreachable" };
  }
}

function stateOf(key: KeyState, owner: DataOwner): PassphraseState {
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

/** A confirmed session whose key check could not reach the server checks again after this, then twice as long each time, up to a minute. */
const CHECK_RETRY_MS = 5_000;
const MAX_CHECK_RETRY_MS = 60_000;

const sameState = (a: EncryptionState, b: EncryptionState) =>
  JSON.stringify(a) === JSON.stringify(b);

/**
 * Encryption with the account's key, unlocked by a passphrase. A signed-in
 * device checks its key against the server's bundle before syncing, so a key
 * reset on another device never syncs; offline, it syncs with the key it holds.
 * Tabs that unlock or reset tell the others, over a `BroadcastChannel` named `<name>:keys`.
 */
export function passphraseEncryption(options: PassphraseOptions = {}): PassphraseEncryption {
  return {
    open(context): OpenedEncryption<PassphraseState, PassphraseActions> {
      const { name, names, routes, device } = context;
      const keys = options.keys ?? httpKeyClient(routes);
      const deviceKeys = options.deviceKeys ?? indexedDBDeviceKeys(names.keys);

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
      let state: PassphraseState = { kind: "checking" };
      let closed = false;
      const listeners = new Set<() => void>();
      // A check of a confirmed session that could not reach the server runs again when this fires, or once the browser is online.
      let retryTimer: ReturnType<typeof setTimeout> | undefined;
      let retryDelayMs = CHECK_RETRY_MS;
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
        if (closed) return;
        const next = stateOf(key, owner);
        if (!sameState(next, state)) state = next;
        for (const listener of Array.from(listeners)) listener();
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
        const reached = server.kind !== "unreachable";
        confirmed = isConfirmed && reached;
        if (!reached) {
          retryTimer = setTimeout(checkAgain, retryDelayMs);
          retryDelayMs = Math.min(retryDelayMs * 2, MAX_CHECK_RETRY_MS);
        } else retryDelayMs = CHECK_RETRY_MS;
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
          return state;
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
        subscribe(listener) {
          listeners.add(listener);
          return () => {
            listeners.delete(listener);
          };
        },
        setAccount(userID, isConfirmed) {
          account = userID === null ? null : { userID, confirmed: isConfirmed };
          check();
        },
        close() {
          closed = true;
          listeners.clear();
          clearTimeout(retryTimer);
          globalThis.removeEventListener?.("online", checkAgain);
          keyChannel?.close();
        },
      };
    },
  };
}

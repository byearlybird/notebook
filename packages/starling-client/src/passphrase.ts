import { absurd, listeners } from "@studio/utils";
import type { KeyID } from "@studio/contract/ids";
import { changePassphrase, createAccountKey, unlockAccountKey } from "./account-key";
import type { AccountKey, KeyBundle } from "./account-key";
import { retryDelayMs } from "./retry";
import type { User } from "@studio/contract";
import { ORPCError } from "@studio/contract/client";
import type { Device } from "./device";
import type { DeviceKey, DeviceKeys, KeyClient } from "./keys";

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

type DataOwner = "this" | "other" | "unknown";

export type PassphraseContext = {
  device: Device;
  keys: KeyClient;
  deviceKeys: DeviceKeys;
  reconfirm(): Promise<void>;
  signedIn(account: User): void;
};

export type OpenedPassphrase = {
  readonly state: PassphraseState | { readonly kind: "checking" };
  readonly actions: PassphraseActions;
  readonly key: AccountKey | null;
  /**
   * Whether `key` was checked against the server since the session was
   * confirmed. Until it is, such as offline, the key may be another account's
   * or one replaced elsewhere, so it syncs no space but the one it already did.
   */
  readonly confirmed: boolean;
  readonly owner: DataOwner;
  subscribe(listener: () => void): () => void;
  setAccount(userID: string | null, confirmed: boolean): void;
  close(): void;
};

type KeyState =
  | { readonly kind: "checking" }
  | { readonly kind: "unlocked"; readonly key: AccountKey }
  | { readonly kind: "setup" }
  | { readonly kind: "locked"; readonly bundle: KeyBundle }
  | { readonly kind: "unavailable" };

type ServerKey =
  | { readonly kind: "not-asked" }
  | { readonly kind: "unreachable" }
  | { readonly kind: "refused" }
  | { readonly kind: "none" }
  | { readonly kind: "bundle"; readonly bundle: KeyBundle };

/**
 * A device's data and key are deleted together, so data that synced belongs to whoever's key the
 * device holds.
 */
function ownerOf(stored: DeviceKey | null, userID: string): DataOwner {
  if (stored === null) return "unknown";
  return stored.userID === userID ? "this" : "other";
}

function keyStateFor(server: ServerKey, own: AccountKey | null): KeyState {
  switch (server.kind) {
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
    const isSessionRefused = error instanceof ORPCError && error.status === 401;
    return isSessionRefused ? { kind: "refused" } : { kind: "unreachable" };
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

const CHECK_RETRY = { baseMs: 5_000, maxMs: 60_000 };

/**
 * A signed-in device checks its key against the server's bundle before syncing, so a key reset on
 * another device never syncs. Offline, it syncs with the key it holds.
 */
export function openPassphrase(context: PassphraseContext): OpenedPassphrase {
  const { device, keys, deviceKeys } = context;

  let key: KeyState = { kind: "checking" };
  // Found by each key check and kept until the next, so unlocking a key here does not make another account's data this one's.
  let owner: DataOwner = "unknown";
  let confirmed = false;
  // Raised to check the key again with nothing else changed.
  let keyVersion = 0;
  let generation = 0;
  let lastInput: string | undefined;
  let account: { userID: string; confirmed: boolean } | null = null;
  let closed = false;
  const stateListeners = listeners();
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let failedChecks = 0;
  const checkAgain = () => {
    if (retryTimer === undefined) return;
    clearTimeout(retryTimer);
    retryTimer = undefined;
    refresh();
  };
  globalThis.addEventListener?.("online", checkAgain);

  function notify() {
    if (!closed) stateListeners.notify();
  }

  function setKey(next: KeyState) {
    key = next;
    notify();
  }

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

  async function keep(userID: string, found: AccountKey) {
    await deviceKeys.write({ userID, key: found });
    await context.reconfirm();
    confirmed = true;
    setKey({ kind: "unlocked", key: found });
  }

  async function saveBundle(bundle: KeyBundle, replaces: KeyID | null) {
    try {
      context.signedIn(await keys.save(bundle, replaces));
    } catch (error) {
      if (error instanceof ORPCError && error.code === "KEY_CONFLICT") refresh();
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
      // The new key stays, so the reloaded app syncs the account's new, empty space.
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
    },
  };
}

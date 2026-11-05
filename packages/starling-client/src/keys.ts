import { parseKeyBundle } from "./db/encryption";
import type { AccountKey, KeyBundle } from "./db/encryption";
import { cookieCredentials, getJSON, postJSON, RelayError } from "./db/http";
import type { Credentials } from "./db/http";
import { isRecord, orThrow } from "@studio/utils";
import { parseUser } from "@byearlybird/starling-protocol/account";
import type { User } from "@byearlybird/starling-protocol/account";
import { parseKeyID } from "@byearlybird/starling-protocol/ids";
import type { KeyID } from "@byearlybird/starling-protocol/ids";

// The account's encryption key (docs/decisions/encryption.md): the server keeps it only
// wrapped with the user's passphrase, and each device that unlocks it keeps it
// as a CryptoKey that cannot be read back out.

/** Another device saved a key since this one last read it. */
export class KeyConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "KeyConflictError";
  }
}

/** The server's copy of the account's key. Every method rejects with the server's message when a request fails. */
export interface KeyClient {
  /** The account's key bundle, or null before it has one. */
  read(): Promise<KeyBundle | null>;
  /**
   * Saves a bundle in place of the key `replaces`, or as the account's first
   * when null, and resolves with the account as saved: a new key moves it to a
   * new space. Rejects with KeyConflictError when the account's key is no longer `replaces`.
   */
  save(bundle: KeyBundle, replaces: KeyID | null): Promise<User>;
}

/** The server's `keys` route, below `base`, a `relayBase`, with the session's `credentials`. */
export function httpKeyClient(base: URL, credentials: Credentials = cookieCredentials): KeyClient {
  const route = new URL("keys", base);
  return {
    async read() {
      const { bundle } = await getJSON(route, credentials);
      if (bundle === null) return null;
      return orThrow(parseKeyBundle(bundle), "Invalid server response");
    },
    async save(bundle, replaces) {
      const { account } = await postJSON(route, { bundle, replaces }, credentials).catch(
        (error: unknown) => {
          throw error instanceof RelayError && error.status === 409
            ? new KeyConflictError(error.message)
            : error;
        },
      );
      return orThrow(parseUser(account), "Invalid server response");
    },
  };
}

/** The key this device unlocked, and whose account it belongs to. */
export type DeviceKey = { userID: string; key: AccountKey };

/** Where this device keeps the key it unlocked: at most one, for the account it syncs as. */
export interface DeviceKeys {
  read(): Promise<DeviceKey | null>;
  write(key: DeviceKey): Promise<void>;
}

const STORE = "keys";
const RECORD = "account";

function request<T>(
  run: (store: IDBObjectStore) => IDBRequest<T>,
  db: IDBDatabase,
  mode: IDBTransactionMode,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE, mode);
    const pending = run(transaction.objectStore(STORE));
    transaction.oncomplete = () => resolve(pending.result);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

/**
 * Keeps the key in its own IndexedDB database, which can hold a CryptoKey as
 * is, so the key stays non-extractable. Deleting the database removes it.
 */
export function indexedDBDeviceKeys(name: string): DeviceKeys {
  let opening: Promise<IDBDatabase> | undefined;
  const open = () =>
    (opening ??= new Promise((resolve, reject) => {
      const opened = indexedDB.open(name, 1);
      opened.onupgradeneeded = () => opened.result.createObjectStore(STORE);
      opened.onsuccess = () => {
        // Let a deletion from another tab, such as on signing out, go ahead.
        opened.result.onversionchange = () => {
          opened.result.close();
          opening = undefined;
        };
        resolve(opened.result);
      };
      opened.onerror = () => {
        opening = undefined;
        reject(opened.error);
      };
    }));
  return {
    async read() {
      const value: unknown = await request((store) => store.get(RECORD), await open(), "readonly");
      if (
        !isRecord(value) ||
        typeof value.userID !== "string" ||
        !isRecord(value.key) ||
        !(value.key.key instanceof CryptoKey) ||
        // Keys kept before records had labels: the device unlocks again to derive one.
        !(value.key.labelKey instanceof CryptoKey)
      )
        return null;
      const keyID = parseKeyID(value.key.keyID);
      if (!keyID.ok) return null;
      const { key, labelKey } = value.key;
      return { userID: value.userID, key: { keyID: keyID.value, key, labelKey } };
    },
    async write(key) {
      await request((store) => store.put(key, RECORD), await open(), "readwrite");
    },
  };
}

/** Keeps the key in memory, for tests. */
export function memoryDeviceKeys(initial: DeviceKey | null = null): DeviceKeys {
  let saved = initial;
  return {
    read: async () => saved,
    write: async (key) => {
      saved = key;
    },
  };
}

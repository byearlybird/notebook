import { parseKeyBundle } from "./account-key";
import type { AccountKey, KeyBundle } from "./account-key";
import { getJSON, postJSON, ServerError } from "./http";
import type { Fetch } from "./http";
import { isRecord, orThrow } from "@studio/utils";
import { parseUser } from "@byearlybird/starling-protocol/account";
import type { User } from "@byearlybird/starling-protocol/account";
import { parseKeyID } from "@byearlybird/starling-protocol/ids";
import type { KeyID } from "@byearlybird/starling-protocol/ids";
import { ROUTES } from "@byearlybird/starling-protocol/routes";

export class KeyConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "KeyConflictError";
  }
}

export interface KeyClient {
  read(): Promise<KeyBundle | null>;
  /**
   * `replaces` is null for the account's first key. Resolves with the account as saved, since a new
   * key moves it to a new space. Rejects with KeyConflictError when the account's key is no longer
   * `replaces`.
   */
  save(bundle: KeyBundle, replaces: KeyID | null): Promise<User>;
}

export function httpKeyClient(base: URL, request: Fetch): KeyClient {
  const route = new URL(ROUTES.keys, base);
  return {
    async read() {
      const { bundle } = await getJSON(request, route);
      if (bundle === null) return null;
      return orThrow(parseKeyBundle(bundle), "Invalid server response");
    },
    async save(bundle, replaces) {
      const { account } = await postJSON(request, route, { bundle, replaces }).catch(
        (error: unknown) => {
          throw error instanceof ServerError && error.status === 409
            ? new KeyConflictError(error.message)
            : error;
        },
      );
      return orThrow(parseUser(account), "Invalid server response");
    },
  };
}

export type DeviceKey = { userID: string; key: AccountKey };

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

/** IndexedDB can hold a CryptoKey as is, so the key stays non-extractable. */
export function indexedDBDeviceKeys(name: string): DeviceKeys {
  let opening: Promise<IDBDatabase> | undefined;
  const open = () =>
    (opening ??= new Promise((resolve, reject) => {
      const opened = indexedDB.open(name, 1);
      opened.onupgradeneeded = () => opened.result.createObjectStore(STORE);
      opened.onsuccess = () => {
        // Let a deletion, such as on signing out, go ahead.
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
        // A key without a secret can't sync: the device unlocks again to keep one.
        !(value.key.secret instanceof CryptoKey)
      )
        return null;
      const keyID = parseKeyID(value.key.keyID);
      if (!keyID.ok) return null;
      return { userID: value.userID, key: { keyID: keyID.value, secret: value.key.secret } };
    },
    async write(key) {
      await request((store) => store.put(key, RECORD), await open(), "readwrite");
    },
  };
}

export function memoryDeviceKeys(initial: DeviceKey | null = null): DeviceKeys {
  let saved = initial;
  return {
    read: async () => saved,
    write: async (key) => {
      saved = key;
    },
  };
}

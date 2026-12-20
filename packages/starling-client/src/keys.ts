import { KeyBundleSchema } from "./account-key";
import type { KeyBundle } from "./account-key";
import * as z from "zod/mini";
import type { User } from "@studio/contract";
import type { ApiClient } from "@studio/contract/client";
import type { KeyID } from "@studio/contract/ids";

export interface KeyClient {
  read(): Promise<KeyBundle | null>;
  /**
   * `replaces` is null for the account's first key. Resolves with the account as saved, since a new
   * key moves it to a new space. Rejects with a `KEY_CONFLICT` ORPCError when the account's key is
   * no longer `replaces`.
   */
  save(bundle: KeyBundle, replaces: KeyID | null): Promise<User>;
}

// The contract checks only what the server relies on, so the rest is checked here.
const SavedBundleSchema = z.nullable(KeyBundleSchema);

export function httpKeyClient(api: ApiClient): KeyClient {
  return {
    async read() {
      const { bundle } = await api.keys.read();
      const parsed = SavedBundleSchema.safeParse(bundle);
      // Not Zod's own error, whose message is a list of issues and would reach the screen.
      if (!parsed.success) throw new TypeError("Invalid server response", { cause: parsed.error });
      return parsed.data;
    },
    async save(bundle, replaces) {
      return (await api.keys.save({ bundle, replaces })).account;
    },
  };
}

const DeviceKeySchema = z.object({
  userID: z.string(),
  // A key without a secret can't sync: the device unlocks again to keep one.
  key: z.object({ keyID: z.string(), secret: z.custom<CryptoKey>((v) => v instanceof CryptoKey) }),
});
export type DeviceKey = z.infer<typeof DeviceKeySchema>;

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
      const value = await request((store) => store.get(RECORD), await open(), "readonly");
      return DeviceKeySchema.safeParse(value).data ?? null;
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

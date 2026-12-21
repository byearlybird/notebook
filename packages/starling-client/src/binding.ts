import * as z from "zod/mini";
import { UserSchema } from "@studio/contract";
import type { User } from "@studio/contract";
import { KeyIDSchema } from "@studio/contract/ids";
import type { SpaceID } from "@studio/contract/ids";
import type { AccountKey } from "./account-key";

/**
 * Whose data this device holds: everything it keeps besides its records, in one record so its parts
 * never disagree. Null on a device that has not signed in since it last removed its data.
 */
export type Binding = {
  /** The account the device last worked as, as it was when `key` was kept. */
  readonly account: User;
  /** The account's key, once unlocked on this device. */
  readonly key: AccountKey | null;
  /** The space the device's files sync with, once they have. */
  readonly spaceID: SpaceID | null;
};

type Listener = (binding: Binding | null) => void;

export interface BindingStore {
  read(): Promise<Binding | null>;
  /** Reads and writes in one step, so two changes never undo each other. */
  update(change: (binding: Binding | null) => Binding | null): Promise<void>;
  /** Told the binding each update on this page leaves. */
  subscribe(listener: Listener): () => void;
}

function subscribers() {
  const set = new Set<Listener>();
  return {
    subscribe: (listener: Listener) => {
      set.add(listener);
      return () => void set.delete(listener);
    },
    notify: (binding: Binding | null) => {
      for (const listener of Array.from(set)) listener(binding);
    },
  };
}

const KeySchema = z.object({
  keyID: KeyIDSchema,
  secret: z.custom<CryptoKey>((value) => value instanceof CryptoKey),
});

const BindingSchema = z.object({
  account: UserSchema,
  key: z.nullable(KeySchema),
  spaceID: z.nullable(z.string()),
});

function parseBinding(value: unknown): Binding | null {
  if (value === undefined) return null;
  const parsed = BindingSchema.safeParse(value);
  if (!parsed.success) console.warn("Ignored an unreadable binding", parsed.error);
  return parsed.data ?? null;
}

const STORE = "keys";
const RECORD = "binding";

function transact<T>(
  db: IDBDatabase,
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => () => T,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE, mode);
    const result = run(transaction.objectStore(STORE));
    transaction.oncomplete = () => resolve(result());
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

/** IndexedDB can hold a CryptoKey as is, so the key stays non-extractable. */
export function indexedDBBinding(name: string, legacy: LegacyNames): BindingStore {
  const changes = subscribers();
  let opening: Promise<IDBDatabase> | undefined;
  const open = () =>
    (opening ??= new Promise((resolve, reject) => {
      let migrated = false;
      const opened = indexedDB.open(name, 2);
      opened.onupgradeneeded = ({ oldVersion }) => {
        const store =
          oldVersion < 1
            ? opened.result.createObjectStore(STORE)
            : opened.transaction!.objectStore(STORE);
        migrateLegacy(store, legacy);
        migrated = true;
      };
      opened.onsuccess = () => {
        if (migrated) forgetLegacy(legacy);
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
      return transact(await open(), "readonly", (store) => {
        const got = store.get(RECORD);
        return () => parseBinding(got.result);
      });
    },
    async update(change) {
      const next = await transact(await open(), "readwrite", (store) => {
        const got = store.get(RECORD);
        let written: Binding | null = null;
        got.onsuccess = () => {
          const saved = parseBinding(got.result);
          written = change(saved);
          if (written === saved) return;
          if (written) store.put(written, RECORD);
          else store.delete(RECORD);
        };
        return () => written;
      });
      changes.notify(next);
    },
    subscribe: changes.subscribe,
  };
}

export function memoryBinding(initial: Binding | null = null): BindingStore {
  const changes = subscribers();
  let saved = initial;
  return {
    read: async () => saved,
    update: async (change) => {
      saved = change(saved);
      changes.notify(saved);
    },
    subscribe: changes.subscribe,
  };
}

// Devices from before the binding kept its parts in three places: the saved session and the space
// in localStorage, the key beside the binding. Moved once, on opening the binding's version 2.
// Delete this once installed devices have moved.

/** `localStorage` keys. */
export type LegacyNames = { session: string; space: string };

const LEGACY_KEY_RECORD = "account";
const LegacySessionSchema = z.object({ account: UserSchema });
const LegacyKeySchema = z.object({ userID: z.string(), key: KeySchema });

function fromLegacy(session: string | null, space: string | null, key: unknown): Binding | null {
  let saved: unknown = null;
  try {
    saved = JSON.parse(session ?? "null");
  } catch {}
  const parsed = LegacySessionSchema.safeParse(saved);
  if (!parsed.success) return null;
  const { account } = parsed.data;
  const kept = LegacyKeySchema.safeParse(key);
  const ownKey = kept.success && kept.data.userID === account.userID ? kept.data.key : null;
  return { account, key: ownKey, spaceID: space };
}

function migrateLegacy(store: IDBObjectStore, legacy: LegacyNames): void {
  const session = localStorage.getItem(legacy.session);
  const space = localStorage.getItem(legacy.space);
  const key = store.get(LEGACY_KEY_RECORD);
  key.onsuccess = () => {
    const binding = fromLegacy(session, space, key.result);
    if (binding) store.put(binding, RECORD);
    store.delete(LEGACY_KEY_RECORD);
  };
}

/** Only once the move is saved. */
function forgetLegacy(legacy: LegacyNames): void {
  localStorage.removeItem(legacy.session);
  localStorage.removeItem(legacy.space);
}

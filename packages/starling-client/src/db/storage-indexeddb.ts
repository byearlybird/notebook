import { openDB } from "idb";
import type { DBSchema, IDBPObjectStore, IDBPTransaction } from "idb";
import { createStorageAdapter } from "./storage";
import type {
  EncodedEntry,
  EncodedScan,
  NativeTransaction,
  Page,
  StorageAdapter,
  StorageDescriptor,
} from "./storage";

interface StorageSchema extends DBSchema {
  entries: { key: ArrayBuffer; value: string };
}
type Store = IDBPObjectStore<StorageSchema, ["entries"], "entries", "readonly" | "readwrite">;
const buffer = (key: Uint8Array): ArrayBuffer =>
  key.buffer.slice(key.byteOffset, key.byteOffset + key.byteLength) as ArrayBuffer;
function keyRange(range: EncodedScan): IDBKeyRange {
  if (range.upper)
    return IDBKeyRange.bound(buffer(range.lower), buffer(range.upper), range.exclusive, true);
  return IDBKeyRange.lowerBound(buffer(range.lower), range.exclusive);
}
async function scan(store: Store, range: EncodedScan): Promise<Page<EncodedEntry>> {
  if (range.reverse) return scanReverse(store, range);
  const limit = Math.min(range.limit, 0xffffffff);
  const query = keyRange(range);
  const [keys, values] = await Promise.all([
    store.getAllKeys(query, limit),
    store.getAll(query, limit),
  ]);
  const items = keys.map((key, index) => ({ key: new Uint8Array(key), value: values[index]! }));
  const lastKey = items.at(-1)?.key;
  const next =
    keys.length === limit && lastKey
      ? await store.openKeyCursor(keyRange({ ...range, lower: lastKey, exclusive: true }))
      : null;
  return { items, hasMore: Boolean(next) };
}

/** Walks keys down with a key cursor, then loads their values with one forward read of that span. */
async function scanReverse(store: Store, range: EncodedScan): Promise<Page<EncodedEntry>> {
  const keys: ArrayBuffer[] = [];
  let cursor = await store.openKeyCursor(keyRange(range), "prev");
  while (cursor && keys.length < range.limit) {
    keys.push(cursor.key);
    cursor = await cursor.continue();
  }
  if (!keys.length) return { items: [], hasMore: false };
  const values = await store.getAll(IDBKeyRange.bound(keys.at(-1)!, keys[0]!));
  return {
    items: keys.map((key, index) => ({
      key: new Uint8Array(key),
      value: values[values.length - 1 - index]!,
    })),
    hasMore: cursor !== null,
  };
}

/** Storage in the browser's IndexedDB database `name`, which tabs on one origin share. */
export function indexedDBStorage({ name }: { name: string }): StorageDescriptor {
  if (typeof name !== "string" || !name)
    throw new TypeError("IndexedDB storage needs a database name");
  return { open: () => createIndexedDBStorage({ name }) };
}

export async function createIndexedDBStorage({ name }: { name: string }): Promise<StorageAdapter> {
  const db = await openDB<StorageSchema>(name, 1, {
    upgrade(db) {
      db.createObjectStore("entries");
    },
    blocking() {
      db.close();
    },
  });
  return createStorageAdapter(
    {
      async run(writable, callback) {
        // Open on the first actual request. Invalid calls and empty callbacks do
        // not need a native transaction or an asynchronous abort event.
        let tx: IDBPTransaction<StorageSchema, ["entries"], "readonly" | "readwrite"> | undefined;
        function getStore(): Store {
          if (!tx) {
            tx = db.transaction("entries", writable ? "readwrite" : "readonly");
            void tx.done.catch(() => {});
          }
          return tx.store;
        }
        // Writes are issued without waiting for them: IndexedDB runs a
        // transaction's requests in order, so later reads still see them. A
        // failed write aborts the transaction and is reported at commit.
        let writeFailure: { error: unknown } | undefined;
        let aborting = false;
        const issue = (requests: Promise<unknown>[]) => {
          for (const request of requests) {
            request.catch((error) => {
              // Requests failing because we aborted are not the cause.
              if (!writeFailure && !aborting) writeFailure = { error };
            });
          }
        };
        const native: NativeTransaction = {
          getMany: (keys) => {
            if (keys.length === 0) return Promise.resolve([]);
            const store = getStore();
            return Promise.all(keys.map((key) => store.get(buffer(key))));
          },
          scan: (range) => scan(getStore(), range),
          putMany: async (entries) => {
            if (entries.length === 0) return;
            const store = getStore();
            issue(entries.map(({ key, value }) => store.put!(value, buffer(key))));
          },
          removeMany: async (keys) => {
            if (keys.length === 0) return;
            const store = getStore();
            issue(keys.map((key) => store.delete!(buffer(key))));
          },
        };
        try {
          const result = await callback(native);
          if (tx)
            await tx.done.catch((error) => {
              throw writeFailure ? writeFailure.error : error;
            });
          return result;
        } catch (error) {
          if (tx) {
            aborting = true;
            try {
              tx.abort();
            } catch {
              /* A request may have already aborted. */
            }
            await tx.done.catch(() => {});
          }
          // Prefer the write that failed over a later request's abort error.
          throw writeFailure ? writeFailure.error : error;
        }
      },
      close() {
        db.close();
      },
    },
    `indexeddb:${name}`,
  );
}

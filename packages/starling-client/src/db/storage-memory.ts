import { compareBytes, createStorageAdapter, SerialQueue } from "./storage";
import type {
  EncodedEntry,
  EncodedScan,
  NativeTransaction,
  StorageAdapter,
  StorageDescriptor,
} from "./storage";

/** Storage that lasts until it closes, for tests and data the app need not keep. Each open starts empty. */
export function memoryStorage(): StorageDescriptor {
  return { open: createMemoryStorage };
}

export async function createMemoryStorage(): Promise<StorageAdapter> {
  const entries: EncodedEntry[] = [];
  const serial = new SerialQueue();
  function lowerBound(key: Uint8Array, exclusive = false): number {
    let start = 0;
    let end = entries.length;
    while (start < end) {
      const mid = Math.floor((start + end) / 2);
      const comparison = compareBytes(entries[mid]!.key, key);
      if (comparison < 0 || (exclusive && comparison === 0)) start = mid + 1;
      else end = mid;
    }
    return start;
  }
  function get(key: Uint8Array): EncodedEntry | undefined {
    const entry = entries[lowerBound(key)];
    return entry && compareBytes(entry.key, key) === 0 ? entry : undefined;
  }
  function replace(key: Uint8Array, entry: EncodedEntry | undefined): void {
    const index = lowerBound(key);
    const exists = entries[index] && compareBytes(entries[index]!.key, key) === 0;
    if (exists) entries.splice(index, 1, ...(entry ? [entry] : []));
    else if (entry) entries.splice(index, 0, entry);
  }
  function scan(range: EncodedScan): { items: EncodedEntry[]; hasMore: boolean } {
    const first = lowerBound(range.lower, range.exclusive);
    const last = range.upper ? lowerBound(range.upper) : entries.length;
    if (range.reverse) {
      const start = Math.max(first, last - range.limit);
      return { items: entries.slice(start, last).reverse(), hasMore: start > first };
    }
    const end = Math.min(last, first + range.limit);
    return { items: entries.slice(first, end), hasMore: end < last };
  }
  return createStorageAdapter({
    run: (writable, callback) =>
      serial.run(async () => {
        const journal = new Map<string, { key: Uint8Array; previous: EncodedEntry | undefined }>();
        function remember(key: Uint8Array) {
          const id = Array.from(key).join(",");
          if (!journal.has(id)) journal.set(id, { key, previous: get(key) });
        }
        const tx: NativeTransaction = {
          getMany: async (keys) => keys.map((key) => get(key)?.value),
          scan: async (range) => scan(range),
          putMany: async (batch) => {
            for (const entry of batch) {
              remember(entry.key);
              replace(entry.key, entry);
            }
          },
          removeMany: async (keys) => {
            for (const key of keys) {
              remember(key);
              replace(key, undefined);
            }
          },
        };
        try {
          return await callback(tx);
        } catch (error) {
          if (writable) for (const { key, previous } of journal.values()) replace(key, previous);
          throw error;
        }
      }),
    close() {
      entries.length = 0;
    },
  });
}

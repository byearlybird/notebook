import type { SessionCache } from "./accounts";
import type { StorageDescriptor } from "./db/storage";

/** What a device does to its own data when its account changes. Both reload the app, so they may never resolve. */
export interface Device {
  /** Deletes this device's records but keeps its session and key, then reloads, such as after encryption was reset. */
  clearData(): Promise<void>;
  /** Deletes this device's records, key and saved session, then reloads, leaving fresh data that belongs to no account. */
  resetLocalData(): Promise<void>;
  /** Stops listening to other tabs. */
  close?(): void;
}

/** Where a Starling app keeps its key and session on the device; its records are in its `StorageDescriptor`. */
export type StorageNames = {
  /** The IndexedDB database holding the account's key once this device unlocks it. */
  keys: string;
  /** The `localStorage` key holding the session this device last saw. */
  session: string;
};

export function deleteDatabase(name: string): Promise<void> {
  return new Promise((resolve, reject) => {
    // Other tabs' connections close when the deletion asks them to, so it is never blocked for long.
    const request = indexedDB.deleteDatabase(name);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

/**
 * Deletes the app's records and key and reloads the page. Every tab of the
 * origin shares them, so the others reload too, over a `BroadcastChannel` named `reloadChannel`.
 */
export function browserDevice(
  names: StorageNames,
  storage: StorageDescriptor,
  session: SessionCache,
  reloadChannel: string,
): Device {
  const reloads = new BroadcastChannel(reloadChannel);
  reloads.onmessage = () => window.location.reload();
  const reload = () => {
    reloads.postMessage("reload");
    window.location.reload();
  };
  return {
    async clearData() {
      await storage.delete();
      reload();
    },
    async resetLocalData() {
      await Promise.all([storage.delete(), deleteDatabase(names.keys)]);
      // Last, since a saved session is how the next start knows data is left to remove if a deletion failed.
      session.write(null);
      reload();
    },
    close() {
      reloads.close();
    },
  };
}

import type { SessionCache } from "./accounts";

/** What a device does to its own data when its account changes. Both reload the app, so they may never resolve. */
export interface Device {
  /** Deletes this device's records but keeps its session and key, then reloads, such as after encryption was reset. */
  clearData(): Promise<void>;
  /** Deletes this device's records, key and saved session, then reloads, leaving fresh data that belongs to no account. */
  resetLocalData(): Promise<void>;
}

/** Where a Starling app keeps its key and session on the device; its records are the app's to keep. */
export type StorageNames = {
  /** The IndexedDB database holding the account's key once this device unlocks it. */
  keys: string;
  /** The `localStorage` key holding the session this device last saw. */
  session: string;
};

function deleteDatabase(name: string): Promise<void> {
  return new Promise((resolve, reject) => {
    // The page's own connection closes when the deletion asks it to, so it is never blocked for long.
    const request = indexedDB.deleteDatabase(name);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

export function webviewDevice(
  names: StorageNames,
  /** The app's records, which each method deletes. */
  records: { delete(): Promise<void> },
  session: SessionCache,
): Device {
  const reload = () => window.location.reload();
  return {
    async clearData() {
      await records.delete();
      reload();
    },
    async resetLocalData() {
      await Promise.all([records.delete(), deleteDatabase(names.keys)]);
      // Last, since a saved session is how the next start knows data is left to remove if a deletion failed.
      session.write(null);
      reload();
    },
  };
}

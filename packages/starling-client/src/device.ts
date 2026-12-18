import type { SessionCache } from "./accounts";

/** Both methods reload the app, so they may never resolve. */
export interface Device {
  /** Keeps the session and key. */
  clearData(): Promise<void>;
  /** Deletes the key and saved session too. */
  resetLocalData(): Promise<void>;
}

export type StorageNames = {
  /** An IndexedDB database. */
  keys: string;
  /** A `localStorage` key. */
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

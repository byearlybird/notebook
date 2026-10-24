import type { SessionCache } from "./accounts";

/** What a device does to its own data when its account changes. Both reload the app, so they may never resolve. */
export interface Device {
  /** Deletes this device's records and files but keeps its session and key, then reloads, such as after encryption was reset. */
  clearData(): Promise<void>;
  /** Deletes this device's records, files, key and saved session, then reloads, leaving fresh data that belongs to no account. */
  resetLocalData(): Promise<void>;
  /** Stops listening to other tabs. */
  close?(): void;
}

/** Where a Starling app keeps its data on the device. */
export type StorageNames = {
  /** The IndexedDB database holding the space's records. */
  data: string;
  /** The IndexedDB database holding files waiting to upload, and downloaded ones. They are plaintext on the device, so they go with the data. */
  files: string;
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
 * Deletes the app's IndexedDB databases and reloads the page. Every tab of the
 * origin shares them, so the others reload too, over a `BroadcastChannel` named `reloadChannel`.
 */
export function browserDevice(
  names: StorageNames,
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
      await Promise.all([deleteDatabase(names.data), deleteDatabase(names.files)]);
      reload();
    },
    async resetLocalData() {
      await Promise.all([
        deleteDatabase(names.data),
        deleteDatabase(names.files),
        deleteDatabase(names.keys),
      ]);
      // Last, since a saved session is how the next start knows data is left to remove if a deletion failed.
      session.write(null);
      reload();
    },
    close() {
      reloads.close();
    },
  };
}

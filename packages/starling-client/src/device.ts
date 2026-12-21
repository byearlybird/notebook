/** Both methods reload the app, so they may never resolve. */
export interface Device {
  /** Keeps the session and key. */
  clearData(): Promise<void>;
  /** Deletes the key and saved session too. */
  resetLocalData(): Promise<void>;
}

function deleteDatabase(name: string): Promise<void> {
  return new Promise((resolve, reject) => {
    // The page's own connection closes when the deletion asks it to, so it is never blocked for long.
    const request = indexedDB.deleteDatabase(name);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

/** `bindingDatabase` is the IndexedDB database that holds the binding. */
export function webviewDevice(
  bindingDatabase: string,
  records: { delete(): Promise<void> },
): Device {
  const reload = () => window.location.reload();
  return {
    async clearData() {
      await records.delete();
      reload();
    },
    async resetLocalData() {
      await records.delete();
      // Last, since the binding is how the next start knows data is left to remove if a deletion failed.
      await deleteDatabase(bindingDatabase);
      reload();
    },
  };
}

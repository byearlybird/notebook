import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { KeyValueStore, SessionCache } from "./accounts";
import type { Device } from "./device";
import type { StorageDescriptor } from "./db/storage";

// A Starling client on Node, such as a CLI: the session and its token in
// files, and a device with no tabs to reload. Records stay in memory and the
// key is asked for on each run, so nothing but the session is left on disk.
export { localSessionCache, storedTokens, type KeyValueStore } from "./accounts";
export { memoryDeviceKeys } from "./keys";
export { memoryStorage } from "./db/storage-sqlite";

/**
 * Keeps each key's value in a file of its name in `directory`, which it
 * creates. Only the user may read them, since one holds the session token.
 */
export function fileStore(directory: string): KeyValueStore {
  const path = (key: string) => join(directory, key);
  return {
    getItem(key) {
      try {
        return readFileSync(path(key), "utf8");
      } catch (error) {
        if (error instanceof Error && "code" in error && error.code === "ENOENT") return null;
        throw error;
      }
    },
    setItem(key, value) {
      mkdirSync(directory, { recursive: true, mode: 0o700 });
      writeFileSync(path(key), value, { mode: 0o600 });
    },
    removeItem(key) {
      rmSync(path(key), { force: true });
    },
  };
}

/**
 * Deletes the app's records, and on a reset its saved session, then calls
 * `restart`, as a browser reloads, so the process starts over with them gone;
 * a CLI exits. The session token stays: signing out removes it.
 */
export function nodeDevice(
  storage: StorageDescriptor,
  session: SessionCache,
  restart: () => void,
): Device {
  return {
    async clearData() {
      await storage.delete();
      restart();
    },
    async resetLocalData() {
      await storage.delete();
      session.write(null);
      restart();
    },
  };
}

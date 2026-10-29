// One tab's candidate to own a database: `openDatabase` starts it with the database's name as the
// worker's name, and it posts a message to its page only if it cannot open the database.
import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import type { SAHPoolUtil, Sqlite3Static } from "@sqlite.org/sqlite-wasm";
import { runOwner } from "./owner";
import type { Files } from "./owner";
import { openConnection } from "./sql";

// The package's types describe a page's globals, where `name` and `postMessage` are the window's.
const scope = globalThis as unknown as { name: string; postMessage(message: unknown): void };

const handoffAttempts = 10;

async function acquire(name: string): Promise<Files> {
  const sqlite3 = await sqlite3InitModule();
  const pool = await installPool(sqlite3, name);
  return {
    open: () => openConnection(sqlite3, new pool.OpfsSAHPoolDb(`/${name}`)),
    delete: () => pool.wipeFiles(),
  };
}

/**
 * The previous owner's tab may still be letting go of the files when this worker gets the lock, and
 * opening them then fails as they are in use. Waits for them a few seconds before giving up.
 */
async function installPool(sqlite3: Sqlite3Static, name: string): Promise<SAHPoolUtil> {
  // A variable, not a literal: the package's types leave out `forceReinitIfPreviouslyFailed`, without
  // which a retry returns the first attempt's failure.
  const options = {
    // One pool per database: a pool's files can be held by one worker, and different databases may
    // be owned by different tabs.
    directory: `.byearlybird-sqlite/${encodeURIComponent(name)}`,
    // By default a failed start deletes the pool, and the database with it.
    preserveOnInitFailure: true,
    forceReinitIfPreviouslyFailed: true,
  };
  for (let attempt = 1; ; attempt++) {
    try {
      return await sqlite3.installOpfsSAHPoolVfs(options);
    } catch (error) {
      const inUse = error instanceof DOMException && error.name === "NoModificationAllowedError";
      if (!inUse || attempt === handoffAttempts) throw error;
      await new Promise((resolve) => setTimeout(resolve, attempt * 100));
    }
  }
}

runOwner({
  name: scope.name,
  locks: navigator.locks,
  acquire: () => acquire(scope.name),
  signal: new AbortController().signal,
}).catch((error: unknown) => {
  scope.postMessage({ message: error instanceof Error ? error.message : String(error) });
});

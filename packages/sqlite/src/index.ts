import { database } from "./database";
import { memoryLink } from "./memory";
import { tabLink } from "./tab";
import type { Database } from "./types";

export type { Database, Row, SqlValue, Transaction } from "./types";
export { isSqlValue } from "./types";

/**
 * Opens the database at `path`, as SQLite's own `sqlite3_open` reads it:
 *
 * - `":memory:"`: a database in this process's memory, empty on each open. Works anywhere.
 * - any other name, such as `"notes.sqlite3"`: a file in the origin's private file system (OPFS),
 *   shared by every tab on the origin. One tab's worker owns the file and runs every tab's
 *   transactions, handing it to another tab's worker when its tab closes. Browsers only.
 *
 * Rejects with the cause when the database cannot be opened, such as a browser whose workers lack
 * OPFS sync access handles (`FileSystemFileHandle.createSyncAccessHandle`).
 */
export async function openDatabase(path: string): Promise<Database> {
  const target = parsePath(path);
  if (target.kind === "memory") return database(await memoryLink());
  return database(await tabLink(opfsOptions(target.name)));
}

/** Deletes the database file at `path`. Every tab that has it open sees an empty database. */
export async function deleteDatabase(path: string): Promise<void> {
  const target = parsePath(path);
  if (target.kind === "memory")
    throw new TypeError("An in-memory SQLite database has no file to delete");
  const link = await tabLink(opfsOptions(target.name));
  await link.wipe();
}

type Target = { kind: "memory" } | { kind: "opfs"; name: string };

function parsePath(path: string): Target {
  if (typeof path !== "string" || path === "")
    throw new TypeError('A SQLite database path must be ":memory:" or a file name');
  if (path === ":memory:") return { kind: "memory" };
  if (/[/\\]/.test(path) || path === "." || path === "..")
    throw new TypeError(
      `A SQLite database file is named without directories: ${JSON.stringify(path)}`,
    );
  return { kind: "opfs", name: path };
}

function opfsOptions(name: string) {
  if (
    typeof Worker === "undefined" ||
    typeof BroadcastChannel === "undefined" ||
    typeof navigator === "undefined" ||
    !navigator.locks
  )
    throw new Error(
      `A SQLite database file needs a browser with workers, Web Locks and BroadcastChannel; use ":memory:" here`,
    );
  return {
    name,
    locks: navigator.locks,
    startOwner: (onFailure: (error: Error) => void) => startWorker(name, onFailure),
  };
}

function startWorker(name: string, onFailure: (error: Error) => void): () => void {
  // Written out as a literal, so an app's bundler, such as Vite, finds the worker and bundles it.
  // The published bundle names `./worker.js` instead (`vite.config.ts`).
  const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module", name });
  worker.onmessage = ({ data }: MessageEvent) => {
    const message = typeof data?.message === "string" ? data.message : "Unknown error";
    onFailure(new Error(`The SQLite database could not be opened: ${message}`));
  };
  worker.onerror = (event) => {
    // A module that fails to load gives an event with no message.
    onFailure(
      new Error(
        `The SQLite database's worker failed to start: ${event.message || "it did not load"}`,
      ),
    );
  };
  return () => worker.terminate();
}

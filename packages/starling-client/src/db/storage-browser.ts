import { absurd, isRecord } from "@studio/utils";
import type { Database, Row, SqlValue, Transaction } from "./sqlite";
import { StorageInUseError } from "./storage";
import type { StorageDescriptor } from "./storage";

/** What a page asks its worker (`storage-browser-worker.ts`), one request at a time. */
export type WorkerRequest =
  | { readonly kind: "begin" }
  | { readonly kind: "run"; readonly sql: string; readonly params: readonly SqlValue[] }
  | { readonly kind: "commit" }
  | { readonly kind: "rollback" }
  | { readonly kind: "delete" };

/** What the worker tells its page: that it opened the file or could not, then each request's answer. */
export type WorkerReply =
  | { readonly kind: "opened" }
  | { readonly kind: "failed"; readonly message: string }
  | { readonly kind: "reply"; readonly id: number; readonly ok: true; readonly value: unknown }
  | { readonly kind: "reply"; readonly id: number; readonly ok: false; readonly message: string };

/**
 * How long a page waits for another to let go of the database. A reload hands it over in well under
 * this; a page still holding it after is another tab, open on the same app.
 */
const LOCK_WAIT_MS = 3000;

/**
 * Records in the SQLite file `<name>` in the origin's private file system (OPFS), which a worker of
 * this page opens and runs each statement on. For a browser: one tab at a time holds the file,
 * through a Web Lock, and opening it in a second tab fails saying so, since nothing announces
 * changes between tabs.
 */
export function browserStorage({ name }: { name: string }): StorageDescriptor {
  let started: Promise<Send> | undefined;
  const send = () => (started ??= startWorker(name));

  // The worker runs one transaction at a time on its one connection, so every handle this
  // descriptor opens takes its turn here.
  let tail: Promise<unknown> = Promise.resolve();
  function inTurn<T>(action: () => Promise<T>): Promise<T> {
    const task = tail.then(action);
    tail = task.catch(() => {});
    return task;
  }

  async function transaction<T>(callback: (tx: Transaction) => Promise<T>): Promise<T> {
    const request = await send();
    await request({ kind: "begin" });
    const tx: Transaction = {
      async exec(sql, params = []) {
        return parseRows(await request({ kind: "run", sql, params }));
      },
    };
    let result;
    try {
      result = await callback(tx);
    } catch (error) {
      await request({ kind: "rollback" }).catch(() => {});
      throw error;
    }
    await request({ kind: "commit" });
    return result;
  }

  return {
    async open() {
      await send();
      let closed = false;
      const run = <T>(callback: (tx: Transaction) => Promise<T>) =>
        closed
          ? Promise.reject(new Error("The SQLite database is closed"))
          : inTurn(() => transaction(callback));
      const database: Database = {
        exec: (sql, params) => run((tx) => tx.exec(sql, params)),
        transaction: run,
        // Waits for the transactions begun so far. The worker keeps the file open for the page's life.
        async close() {
          closed = true;
          await tail;
        },
      };
      return database;
    },
    async delete() {
      await inTurn(async () => (await send())({ kind: "delete" }));
    },
  };
}

/** Sends the worker a request and resolves with its answer. */
type Send = (request: WorkerRequest) => Promise<unknown>;

async function startWorker(name: string): Promise<Send> {
  await holdLock(name);
  // Written out as a literal, so the app's bundler finds the worker and bundles it.
  const worker = new Worker(new URL("./storage-browser-worker.ts", import.meta.url), {
    type: "module",
    name,
  });
  const pending = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>();
  let nextId = 0;
  let failure: Error | undefined;
  let opened!: () => void;
  let refused!: (error: Error) => void;
  const ready = new Promise<void>((resolve, reject) => {
    opened = resolve;
    refused = reject;
  });

  function fail(error: Error) {
    failure ??= error;
    refused(failure);
    for (const call of pending.values()) call.reject(failure);
    pending.clear();
  }

  worker.onmessage = ({ data }: MessageEvent) => {
    const reply = parseReply(data);
    if (!reply) return fail(new Error("The SQLite worker sent something other than a reply"));
    switch (reply.kind) {
      case "opened":
        return opened();
      case "failed":
        return fail(new Error(`The SQLite worker failed: ${reply.message}`));
      case "reply": {
        const call = pending.get(reply.id);
        pending.delete(reply.id);
        if (reply.ok) call?.resolve(reply.value);
        else call?.reject(new Error(reply.message));
        return;
      }
      default:
        return absurd(reply);
    }
  };
  worker.onerror = (event) => {
    // A module that fails to load gives an event with no message.
    fail(new Error(`The SQLite worker stopped: ${event.message || "it did not load"}`));
  };

  await ready;
  return (request) => {
    if (failure) return Promise.reject(failure);
    const id = nextId++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      worker.postMessage({ id, request });
    });
  };
}

/** Takes the database's lock for this page's life, or fails once another page has held it too long. */
function holdLock(name: string): Promise<void> {
  if (!navigator.locks)
    return Promise.reject(new Error("Keeping records in the browser needs Web Locks"));
  return new Promise((granted, refused) => {
    navigator.locks
      .request(
        `starling-sqlite:${name}`,
        { signal: AbortSignal.timeout(LOCK_WAIT_MS) },
        // Never settles, so the lock is released only when the page goes away.
        () => {
          granted();
          return new Promise<never>(() => {});
        },
      )
      .catch((error: unknown) => {
        const timedOut = error instanceof DOMException && error.name === "TimeoutError";
        refused(timedOut ? new StorageInUseError() : error);
      });
  });
}

function parseReply(data: unknown): WorkerReply | null {
  if (!isRecord(data)) return null;
  switch (data.kind) {
    case "opened":
      return { kind: "opened" };
    case "failed":
      return typeof data.message === "string" ? { kind: "failed", message: data.message } : null;
    case "reply":
      if (typeof data.id !== "number") return null;
      if (data.ok === true) return { kind: "reply", id: data.id, ok: true, value: data.value };
      if (data.ok === false && typeof data.message === "string")
        return { kind: "reply", id: data.id, ok: false, message: data.message };
      return null;
    default:
      return null;
  }
}

function parseRows(value: unknown): Row[] {
  if (!Array.isArray(value) || !value.every(isRecord))
    throw new TypeError("The SQLite worker replied with something other than rows");
  // The worker reads each row from SQLite, which only holds `SqlValue`s.
  return value as Row[];
}

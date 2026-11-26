// The worker `browserStorage` starts: it owns the database file in the origin's private file system
// (OPFS) and runs the statements its page sends, one at a time. Only the page holding the
// database's Web Lock starts one, so a single worker ever opens the file.
import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import type {
  Database,
  PreparedStatement,
  SAHPoolUtil,
  Sqlite3Static,
} from "@sqlite.org/sqlite-wasm";
import { absurd, isRecord } from "@studio/utils";
import type { Row, SqlValue } from "./sqlite";
import type { WorkerReply, WorkerRequest } from "./storage-browser";

// The package's types describe a page's globals, where these are the window's.
const scope = globalThis as unknown as {
  name: string;
  postMessage(message: WorkerReply): void;
  onmessage: ((event: MessageEvent) => void) | null;
};

/** How often to try the files while the page this one replaced, as on a reload, still holds them. */
const HANDOFF_ATTEMPTS = 10;

// What may follow a statement without being one: whitespace, semicolons and comments.
const emptySql = /^(?:\s|;|--[^\n]*|\/\*[\s\S]*?\*\/)*$/;

const endedTransaction = () =>
  new Error(
    "This SQLite transaction already ended, rolled back after an error or by one of its own statements, so this was not run",
  );

type Connection = {
  begin(): void;
  run(sql: string, params: readonly SqlValue[]): Row[];
  commit(): void;
  rollback(): void;
  close(): void;
};

function openConnection(sqlite3: Sqlite3Static, db: Database): Connection {
  // WAL commits several times faster than the rollback journal, which `opfs-sahpool` adds and removes
  // as a file per transaction. WAL needs exclusive locking in this VFS, which costs nothing as only
  // this worker opens the file. NORMAL may lose the latest commits on power loss but never corrupts.
  db.exec("PRAGMA locking_mode = EXCLUSIVE");
  db.exec("PRAGMA journal_mode = WAL");
  db.exec("PRAGMA synchronous = NORMAL");

  // SQLite rolls a transaction back on some errors, after which statements would each commit alone.
  const inTransaction = () => !sqlite3.capi.sqlite3_get_autocommit(db.pointer!);

  function prepare(sql: string): PreparedStatement {
    const statement = db.prepare(sql);
    // SQLite prepares the first statement and ignores the rest, which would be lost silently.
    const first = sqlite3.capi.sqlite3_sql(statement.pointer!) ?? "";
    if (!emptySql.test(sql.slice(first.length))) {
      statement.finalize();
      throw new TypeError("exec runs one SQL statement; run each of several with its own exec");
    }
    return statement;
  }

  return {
    begin: () => db.exec("BEGIN"),
    run(sql, params) {
      if (!inTransaction()) throw endedTransaction();
      const statement = prepare(sql);
      const rows: Row[] = [];
      try {
        // Binding even an empty array to a statement without parameters throws.
        if (params.length > 0) statement.bind([...params]);
        // SQLite gives back only the values it stores, which are `SqlValue`s.
        while (statement.step()) rows.push(statement.get({}) as Row);
      } finally {
        statement.finalize();
      }
      return rows;
    },
    commit() {
      if (!inTransaction()) throw endedTransaction();
      try {
        db.exec("COMMIT");
      } catch (error) {
        if (inTransaction()) db.exec("ROLLBACK");
        throw error;
      }
    },
    rollback() {
      if (inTransaction()) db.exec("ROLLBACK");
    },
    close() {
      db.close();
    },
  };
}

/** The previous page's worker may still be letting go of the files, which then fail as in use. */
async function installPool(sqlite3: Sqlite3Static, name: string): Promise<SAHPoolUtil> {
  // A variable, not a literal: the package's types leave out `forceReinitIfPreviouslyFailed`,
  // without which a retry returns the first attempt's failure.
  const options = {
    directory: `.starling/${encodeURIComponent(name)}`,
    // By default a failed start deletes the pool, and the database with it.
    preserveOnInitFailure: true,
    forceReinitIfPreviouslyFailed: true,
  };
  for (let attempt = 1; ; attempt++) {
    try {
      return await sqlite3.installOpfsSAHPoolVfs(options);
    } catch (error) {
      const inUse = error instanceof DOMException && error.name === "NoModificationAllowedError";
      if (!inUse || attempt === HANDOFF_ATTEMPTS) throw error;
      await new Promise((resolve) => setTimeout(resolve, attempt * 100));
    }
  }
}

function parseRequest(data: unknown): { id: number; request: WorkerRequest } | null {
  if (!isRecord(data) || typeof data.id !== "number" || !isRecord(data.request)) return null;
  const { request } = data;
  switch (request.kind) {
    case "begin":
    case "commit":
    case "rollback":
    case "delete":
      return { id: data.id, request: { kind: request.kind } };
    case "run":
      if (typeof request.sql !== "string" || !Array.isArray(request.params)) return null;
      return { id: data.id, request: { kind: "run", sql: request.sql, params: request.params } };
    default:
      return null;
  }
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

async function serve(name: string): Promise<void> {
  const sqlite3 = await sqlite3InitModule();
  const pool = await installPool(sqlite3, name);
  const open = () => openConnection(sqlite3, new pool.OpfsSAHPoolDb(`/${name}`));
  let connection = open();

  async function handle(request: WorkerRequest): Promise<unknown> {
    switch (request.kind) {
      case "begin":
        return connection.begin();
      case "run":
        return connection.run(request.sql, request.params);
      case "commit":
        return connection.commit();
      case "rollback":
        return connection.rollback();
      case "delete":
        connection.close();
        try {
          await pool.wipeFiles();
        } finally {
          connection = open();
        }
        return undefined;
      default:
        return absurd(request);
    }
  }

  // The page sends a request only once the one before it is answered, so none overlap.
  scope.onmessage = ({ data }) => {
    const parsed = parseRequest(data);
    // Failing every call beats leaving this one unanswered, which would stall the page's queue.
    if (!parsed)
      return scope.postMessage({
        kind: "failed",
        message: "it was sent something other than a request",
      });
    handle(parsed.request).then(
      (value) => scope.postMessage({ kind: "reply", id: parsed.id, ok: true, value }),
      (error: unknown) =>
        scope.postMessage({ kind: "reply", id: parsed.id, ok: false, message: message(error) }),
    );
  };
  scope.postMessage({ kind: "opened" });
}

serve(scope.name).catch((error: unknown) => {
  scope.postMessage({ kind: "failed", message: message(error) });
});

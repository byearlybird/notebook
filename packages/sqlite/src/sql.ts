import type { Database, PreparedStatement, Sqlite3Static } from "@sqlite.org/sqlite-wasm";
import type { SqlValue as WasmValue } from "@sqlite.org/sqlite-wasm";
import type { SqlValue } from "./types";

/** One SQLite connection and its prepared statements. Every call runs synchronously, as SQLite does. */
export type Connection = {
  begin(): void;
  commit(): void;
  /** Rolls back the open transaction, if SQLite has not already rolled it back after an error. */
  rollback(): void;
  /** False once a transaction has ended, including when SQLite rolled it back after an error. */
  inTransaction(): boolean;
  exec(sql: string, params: readonly SqlValue[]): Result;
  close(): void;
};

/** A statement's rows as arrays, with the column names once. */
export type Result = { columns: string[]; rows: SqlValue[][] };

// What may follow a statement without being one: whitespace, semicolons and comments.
const emptySql = /^(?:\s|;|--[^\n]*|\/\*[\s\S]*?\*\/)*$/;

export function openConnection(sqlite3: Sqlite3Static, db: Database): Connection {
  // WAL, measured several times faster to commit than a rollback journal, which `opfs-sahpool` adds and
  // removes as a file per transaction. WAL needs exclusive locking in this VFS, which costs nothing
  // here as only the owner opens the file. NORMAL may lose the latest commits on power loss but never
  // corrupts the database. An in-memory database ignores all three.
  db.exec("PRAGMA locking_mode = EXCLUSIVE");
  db.exec("PRAGMA journal_mode = WAL");
  db.exec("PRAGMA synchronous = NORMAL");
  // SQLite's own `lower` knows ASCII only.
  db.createFunction("unicode_lower", {
    arity: 1,
    deterministic: true,
    xFunc: (_, text) => (typeof text === "string" ? text.toLowerCase() : text),
  });

  const inTransaction = () => !sqlite3.capi.sqlite3_get_autocommit(db.pointer!);

  const statements = new Map<string, PreparedStatement>();
  function prepare(sql: string): PreparedStatement {
    let statement = statements.get(sql);
    if (!statement) {
      statement = db.prepare(sql);
      // SQLite prepares the first statement and ignores the rest, which would be lost silently.
      const first = sqlite3.capi.sqlite3_sql(statement.pointer!) ?? "";
      if (!emptySql.test(sql.slice(first.length))) {
        statement.finalize();
        throw new TypeError("exec runs one SQL statement; run each of several with its own exec");
      }
      statements.set(sql, statement);
    }
    return statement;
  }

  return {
    begin() {
      db.exec("BEGIN");
    },
    commit() {
      db.exec("COMMIT");
    },
    rollback() {
      if (inTransaction()) db.exec("ROLLBACK");
    },
    inTransaction,
    exec(sql, params) {
      const statement = prepare(sql);
      const rows: SqlValue[][] = [];
      // The statement is left ready for its next use even if it fails.
      try {
        // Binding even an empty array to a statement without parameters throws.
        if (params.length > 0) statement.bind(params);
        while (statement.step()) rows.push((statement.get([]) as WasmValue[]).map(toSqlValue));
      } finally {
        statement.reset(true);
      }
      // Asking a statement without result columns for its names throws.
      return { columns: statement.columnCount ? statement.getColumnNames() : [], rows };
    },
    close() {
      for (const statement of statements.values()) statement.finalize();
      statements.clear();
      db.close();
    },
  };
}

/** The wasm build hands blobs back as `Uint8Array`; its types allow more. */
function toSqlValue(value: WasmValue): SqlValue {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (value instanceof Int8Array)
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  return value;
}

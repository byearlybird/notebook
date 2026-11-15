import type { Database, Row, SqlValue, Transaction } from "./sqlite";
import type { StorageDescriptor } from "./storage";

// What may follow a statement without being one: whitespace, semicolons and comments.
const emptySql = /^(?:\s|;|--[^\n]*|\/\*[\s\S]*?\*\/)*$/;

// Asked of Node rather than imported: Vite refuses to bundle a Node built-in for tests that run
// with a DOM, which it treats as pages.
const { DatabaseSync } = process.getBuiltinModule("node:sqlite");

const MAX_INT64 = 2n ** 63n - 1n;

/**
 * Node binds every number as REAL, so whole numbers are bound as bigints, which it binds as
 * INTEGER, the way the apps' plugin binds them. One beyond 64 bits stays REAL.
 */
function bound(value: SqlValue): SqlValue {
  if (typeof value !== "number" || !Number.isInteger(value)) return value;
  const integer = BigInt(value);
  return integer > MAX_INT64 || integer < -MAX_INT64 ? value : integer;
}

/** Integers are read as bigints so none loses precision; the safe ones become numbers again. */
function readRow(row: Record<string, unknown>): Row {
  const read: Row = {};
  for (const [column, value] of Object.entries(row)) {
    const safe = typeof value === "bigint" && Number.isSafeInteger(Number(value));
    read[column] = safe ? Number(value) : (value as SqlValue);
  }
  return read;
}

/** A SQLite database in this process's memory, on Node's own SQLite, for tests. Empty on each open. */
export function openMemoryDatabase(): Database {
  const db = new DatabaseSync(":memory:");
  let tail: Promise<unknown> = Promise.resolve();
  let closing: Promise<void> | undefined;

  const tx: Transaction = {
    async exec(sql, params = []) {
      const statement = db.prepare(sql);
      // SQLite prepares the first statement and ignores the rest, which would be lost silently.
      if (!emptySql.test(sql.slice(statement.sourceSQL.length)))
        throw new TypeError("exec runs one SQL statement; run each of several with its own exec");
      statement.setReadBigInts(true);
      return statement.all(...params.map(bound)).map(readRow);
    },
  };

  function transaction<T>(callback: (tx: Transaction) => Promise<T>): Promise<T> {
    if (closing) return Promise.reject(new Error("The SQLite database is closed"));
    const task = tail.then(async () => {
      db.exec("BEGIN");
      try {
        const result = await callback(tx);
        db.exec("COMMIT");
        return result;
      } catch (error) {
        // SQLite has already rolled back after some errors.
        if (db.isTransaction) db.exec("ROLLBACK");
        throw error;
      }
    });
    tail = task.catch(() => {});
    return task;
  }

  return {
    exec: (sql, params) => transaction((inner) => inner.exec(sql, params)),
    transaction,
    close() {
      closing ??= tail.then(() => db.close());
      return closing;
    },
  };
}

/** Records in memory, for tests. Each open starts empty, so there is nothing to delete. */
export function memoryStorage(): StorageDescriptor {
  return { open: async () => openMemoryDatabase(), delete: async () => {} };
}

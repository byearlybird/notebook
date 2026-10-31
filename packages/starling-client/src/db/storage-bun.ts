import { Database as BunDatabase } from "bun:sqlite";
import { rm } from "node:fs/promises";
import { resolve } from "node:path";
import { isSqlValue } from "@byearlybird/sqlite";
import type { Database, Row, SqlValue, Transaction } from "@byearlybird/sqlite";
import type { StorageDescriptor } from "./storage";

/**
 * Records in the SQLite file at `path`, through Bun's own `bun:sqlite`: shared by every handle on it
 * in this process, which announce their changes to each other, and locked against other processes.
 * Bun only. Each handle is a `Database` that behaves as `@byearlybird/sqlite`'s does.
 */
export function bunStorage({ path }: { path: string }): StorageDescriptor {
  const file = resolve(path);
  return {
    open: async () => openHandle(file),
    delete: () => deleteFile(file),
    sharedName: `sqlite:${file}`,
  };
}

/** A file's one connection, and the turns its handles' transactions take on it. */
type OpenFile = { connection: BunDatabase; handles: number; tail: Promise<unknown> };

// Every handle on a file in this process shares one connection. Two would each hold a write lock
// across a transaction's awaits, and SQLite waits for a lock by blocking the one thread that could
// release it.
const openFiles = new Map<string, OpenFile>();

function connect(file: string): BunDatabase {
  // Integers come back as bigints, so none beyond safe ones loses precision; `fromSqlite` turns
  // safe ones back into numbers.
  const connection = new BunDatabase(file, { create: true, safeIntegers: true });
  // As `@byearlybird/sqlite` does. Exclusive locking also refuses another process the file,
  // rather than having it wait on a lock held across a transaction's awaits.
  connection.run("PRAGMA locking_mode = EXCLUSIVE");
  connection.run("PRAGMA journal_mode = WAL");
  connection.run("PRAGMA synchronous = NORMAL");
  // The engine's case-insensitive `contains`; SQLite's own `lower` knows ASCII only.
  connection.function("unicode_lower", { deterministic: true }, (text: SqlValue) =>
    typeof text === "string" ? text.toLowerCase() : text,
  );
  return connection;
}

/** Runs `action` once every earlier turn on `open` has settled. */
function turn<T>(open: OpenFile, action: () => T | Promise<T>): Promise<T> {
  const task = open.tail.then(action);
  open.tail = task.catch(() => {});
  return task;
}

function openHandle(file: string): Database {
  const open = openFiles.get(file) ?? {
    connection: connect(file),
    handles: 0,
    tail: Promise.resolve(),
  };
  openFiles.set(file, open);
  open.handles++;
  let closing: Promise<void> | undefined;

  const transaction = <T>(callback: (tx: Transaction) => Promise<T>): Promise<T> => {
    if (closing) return Promise.reject(new Error("The SQLite database is closed"));
    return turn(open, async () => {
      // Read at the turn, as deleting the file replaces the connection.
      const { connection } = open;
      connection.run("BEGIN");
      const tx: Transaction = {
        async exec(sql, params = []) {
          // Without this, the statements after an error SQLite rolled back for, such as
          // `INSERT OR ROLLBACK`'s, would each commit on their own.
          if (!connection.inTransaction) throw endedTransaction();
          return run(connection, sql, params);
        },
      };
      try {
        const result = await callback(tx);
        if (!connection.inTransaction) throw endedTransaction();
        connection.run("COMMIT");
        return result;
      } catch (error) {
        if (connection.inTransaction) connection.run("ROLLBACK");
        throw error;
      }
    });
  };

  return {
    exec: (sql, params) => transaction((tx) => tx.exec(sql, params)),
    transaction,
    close() {
      closing ??= turn(open, () => {
        if (--open.handles > 0) return;
        openFiles.delete(file);
        open.connection.close();
      });
      return closing;
    },
  };
}

/** Deletes the file and its write-ahead log; handles that have it open see it empty. */
async function deleteFile(file: string): Promise<void> {
  const open = openFiles.get(file);
  if (!open) return removeFiles(file);
  await turn(open, async () => {
    open.connection.close();
    try {
      await removeFiles(file);
    } finally {
      open.connection = connect(file);
    }
  });
}

async function removeFiles(file: string): Promise<void> {
  for (const suffix of ["", "-wal", "-shm"]) await rm(`${file}${suffix}`, { force: true });
}

const endedTransaction = () =>
  new Error(
    "This SQLite transaction already ended, rolled back after an error or ended by one of its own statements, so this was not run",
  );

/** Runs one statement and returns its rows keyed by column, as `@byearlybird/sqlite` does. */
function run(connection: BunDatabase, sql: string, params: readonly SqlValue[]): Row[] {
  // Bun would bind `true` as 1; `@byearlybird/sqlite` refuses it.
  if (!params.every(isSqlValue))
    throw new TypeError("SQL parameters must be strings, numbers, bigints, nulls or Uint8Arrays");
  // `query` caches each statement by its SQL.
  const statement = connection.query(sql);
  if (!checkedSql.has(sql)) {
    if (!holdsOneStatement(connection, sql, statement.toString()))
      throw new TypeError("exec runs one SQL statement; run each of several with its own exec");
    checkedSql.add(sql);
  }
  const columns = statement.columnNames;
  return statement.values(...params.map(toSqlite)).map((values) => {
    const row: Row = {};
    values.forEach((value, i) => (row[columns[i]!] = fromSqlite(value)));
    return row;
  });
}

const checkedSql = new Set<string>();

// What may follow a statement without being one: whitespace, semicolons and comments.
const emptySql = /^(?:\s|;|--[^\n]*|\/\*[\s\S]*?\*\/)*$/;

/**
 * Whether the statement prepared from `sql`, whose text is `first`, is all of it. Bun prepares the
 * first of several statements, drops the rest without saying, and gives no way to them;
 * `toString()` gives the first statement's text, each parameter written as NULL. So this finds the
 * first `;` whose prefix prepares to the same text, which ends the first statement, and checks that
 * nothing but comments follows. A `;` inside a string, comment or trigger body leaves a prefix that
 * fails to prepare or prepares to other text.
 */
function holdsOneStatement(connection: BunDatabase, sql: string, first: string): boolean {
  for (let end = sql.indexOf(";"); end !== -1; end = sql.indexOf(";", end + 1)) {
    let prefix;
    try {
      prefix = connection.prepare(sql.slice(0, end + 1));
    } catch {
      continue;
    }
    const same = prefix.toString() === first;
    prefix.finalize();
    if (same) return emptySql.test(sql.slice(end + 1));
  }
  return true;
}

/** Integral numbers bind as INTEGER, as wasm binds them; Bun binds those beyond 32 bits as REAL. */
function toSqlite(value: SqlValue): SqlValue {
  if (typeof value === "number" && Number.isInteger(value) && Math.abs(value) < 2 ** 63)
    return BigInt(value);
  return value;
}

function fromSqlite(value: SqlValue): SqlValue {
  if (
    typeof value === "bigint" &&
    value >= Number.MIN_SAFE_INTEGER &&
    value <= Number.MAX_SAFE_INTEGER
  )
    return Number(value);
  return value;
}

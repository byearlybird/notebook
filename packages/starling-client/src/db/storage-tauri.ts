import type { Database, Row, SqlValue, Transaction } from "./sqlite";
import { isRecord } from "@studio/utils";
import type { StorageDescriptor } from "./storage";

/**
 * Tauri's `invoke`, from `@tauri-apps/api/core`: the app passes it, so this package does not
 * depend on Tauri.
 */
export type Invoke = (command: string, args: Record<string, unknown>) => Promise<unknown>;

/**
 * Records in the SQLite file `<name>.sqlite3` in the app's data directory, which the app's
 * `tauri-plugin-sqlite` (`plugins/tauri-plugin-sqlite`) opens and runs each statement on. For a
 * Tauri app with one webview: nothing announces changes to another.
 */
export function tauriStorage({
  name,
  invoke,
}: {
  name: string;
  invoke: Invoke;
}): StorageDescriptor {
  const file = `${name}.sqlite3`;
  const call = (command: string, args: Record<string, unknown> = {}) =>
    invoke(`plugin:sqlite|${command}`, { name: file, ...args }).catch((reason: unknown) => {
      // The plugin's failures arrive as strings.
      throw reason instanceof Error ? reason : new Error(String(reason));
    });

  // The plugin runs one transaction at a time on the file's one connection, so every handle this
  // descriptor opens takes its turn here.
  let tail: Promise<unknown> = Promise.resolve();
  function inTurn<T>(action: () => Promise<T>): Promise<T> {
    const task = tail.then(action);
    tail = task.catch(() => {});
    return task;
  }

  async function transaction<T>(callback: (tx: Transaction) => Promise<T>): Promise<T> {
    const id = await call("begin");
    const tx: Transaction = {
      async exec(sql, params = []) {
        const invalid = invalidStatement(sql, params);
        if (invalid) throw invalid;
        return parseRows(await call("exec", { transaction: id, sql, params }));
      },
    };
    let result;
    try {
      result = await callback(tx);
    } catch (error) {
      await call("rollback", { transaction: id }).catch(() => {});
      throw error;
    }
    await call("commit", { transaction: id });
    return result;
  }

  return {
    async open() {
      // Rolls back what a page since reloaded left open, between this page's transactions.
      await inTurn(() => call("open"));
      let closed = false;
      const run = <T>(callback: (tx: Transaction) => Promise<T>) =>
        closed
          ? Promise.reject(new Error("The SQLite database is closed"))
          : inTurn(() => transaction(callback));
      const database: Database = {
        exec: (sql, params) => run((tx) => tx.exec(sql, params)),
        transaction: run,
        // Waits for the transactions begun so far. The plugin keeps the file open for the app's life.
        async close() {
          closed = true;
          await tail;
        },
      };
      return database;
    },
    async delete() {
      await call("delete");
    },
  };
}

/** Why a statement cannot be sent: the plugin holds text, numbers and nulls, and JSON would change anything else on the way. */
function invalidStatement(sql: string, params: readonly SqlValue[]): TypeError | undefined {
  if (typeof sql !== "string") return new TypeError("A SQL statement must be a string");
  const sendable = (value: unknown) =>
    value === null || typeof value === "string" || Number.isFinite(value);
  if (!Array.isArray(params) || !params.every(sendable))
    return new TypeError("SQL parameters must be strings, finite numbers or nulls");
  return undefined;
}

/** What the plugin's `exec` replies with, as rows keyed by column name. */
function parseRows(value: unknown): Row[] {
  const isValue = (value: unknown) =>
    value === null || typeof value === "string" || typeof value === "number";
  const isRow = (row: unknown): row is SqlValue[] => Array.isArray(row) && row.every(isValue);
  const columns = isRecord(value) ? value.columns : undefined;
  const rows = isRecord(value) ? value.rows : undefined;
  if (
    !Array.isArray(columns) ||
    !columns.every((column) => typeof column === "string") ||
    !Array.isArray(rows) ||
    !rows.every(isRow)
  )
    throw new TypeError("The SQLite plugin replied with something other than rows");
  return rows.map((values) => {
    const row: Row = {};
    columns.forEach((column, index) => (row[column] = values[index] ?? null));
    return row;
  });
}

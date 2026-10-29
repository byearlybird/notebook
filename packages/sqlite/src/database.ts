import { parseResult } from "./protocol";
import type { Operation } from "./protocol";
import { isSqlValue } from "./types";
import type { Database, SqlValue, Transaction } from "./types";

/** What a begun transaction is sent: its statements, then its commit or rollback. */
export type Step =
  | { readonly kind: "run"; readonly operation: Operation }
  | { readonly kind: "commit" }
  | { readonly kind: "rollback" };

/** A client's way to whoever runs its transactions: another tab's worker, or a server in this process. */
export type Link = {
  /** Begins a transaction once its turn comes, and returns how to send it each step. */
  begin(): Promise<(step: Step) => Promise<unknown>>;
  close(): void;
};

/** Why a statement cannot be sent: SQLite could not hold its parameters, which the owner would refuse. */
function invalidStatement(sql: string, params: readonly SqlValue[]): TypeError | undefined {
  if (typeof sql !== "string") return new TypeError("A SQL statement must be a string");
  if (!Array.isArray(params) || !params.every(isSqlValue))
    return new TypeError("SQL parameters must be strings, numbers, bigints, nulls or Uint8Arrays");
  return undefined;
}

/** A database over `link`, closed once its transactions in flight have settled. */
export function database(link: Link): Database {
  let closing: Promise<void> | undefined;
  const inFlight = new Set<Promise<unknown>>();

  async function transaction<T>(callback: (tx: Transaction) => Promise<T>): Promise<T> {
    // The owner runs one transaction at a time.
    const send = await link.begin();
    const tx: Transaction = {
      async exec(sql, params = []) {
        // Checked here so that a value SQLite cannot hold fails the same way in memory and through
        // a worker, which would drop the message.
        const invalid = invalidStatement(sql, params);
        if (invalid) throw invalid;
        return parseResult(await send({ kind: "run", operation: { sql, params } }));
      },
    };
    let result;
    try {
      result = await callback(tx);
    } catch (error) {
      await send({ kind: "rollback" }).catch(() => {});
      throw error;
    }
    await send({ kind: "commit" });
    return result;
  }

  function track<T>(task: Promise<T>): Promise<T> {
    inFlight.add(task);
    const done = () => inFlight.delete(task);
    task.then(done, done);
    return task;
  }
  const run = <T>(callback: (tx: Transaction) => Promise<T>) =>
    closing
      ? Promise.reject(new Error("The SQLite database is closed"))
      : track(transaction(callback));

  return {
    exec: (sql, params) => run((tx) => tx.exec(sql, params)),
    transaction: run,
    close() {
      closing ??= Promise.allSettled(inFlight).then(() => link.close());
      return closing;
    },
  };
}

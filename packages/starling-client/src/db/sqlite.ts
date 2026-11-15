/** A value SQLite stores or binds: TEXT, INTEGER or REAL, NULL and BLOB. Integers beyond `Number.MAX_SAFE_INTEGER` come back as `bigint`. */
export type SqlValue = string | number | bigint | null | Uint8Array;

/** A row, keyed by column name. Name computed columns with `AS`; of two columns with one name, the last wins. */
export type Row = Record<string, SqlValue>;

export interface Transaction {
  /** Runs one statement and returns its rows, `[]` for a statement without results. A failure rejects here and, if rethrown, rolls the transaction back. */
  exec(sql: string, params?: readonly SqlValue[]): Promise<Row[]>;
}

/** A SQLite database as the engine uses it: `tauriStorage` opens one in an app, `memoryStorage` in tests. */
export interface Database {
  /** Runs one statement in a transaction of its own. SQL holding several statements is refused. */
  exec(sql: string, params?: readonly SqlValue[]): Promise<Row[]>;
  /** Runs `callback`'s statements in one transaction, committed when it returns and rolled back when it throws. Transactions run one at a time, in the order begun. */
  transaction<T>(callback: (tx: Transaction) => Promise<T>): Promise<T>;
  /** Waits for transactions in flight, then closes. */
  close(): Promise<void>;
}

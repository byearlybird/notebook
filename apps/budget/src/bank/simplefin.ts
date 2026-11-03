import { Err, isRecord, localDayKey, Ok, parseArray, parseJSON, parseString } from "@studio/utils";
import type { DayKey, ParseError, Result } from "@studio/utils";
import type { Account, AccountID } from "../accounts/account";
import type { TransactionID } from "../transactions/transaction";

/**
 * Reads SimpleFIN Bridge's account set (protocol version 2,
 * https://www.simplefin.org/protocol.html), which the ai Worker passes back
 * unchanged, and turns its transactions into the budget's.
 */

/** A bank account, keyed by its connection and its ID, since an ID is only unique within its connection. */
export type BankAccount = {
  readonly key: string;
  readonly name: string;
  readonly connectionName: string;
  readonly currency: string;
  readonly balanceMilli: number;
  /** When the bank reported the balance, in Unix seconds. */
  readonly balanceDateSec: number;
  readonly transactions: readonly BankTransaction[];
};

export type BankTransaction = {
  /** Unique within its account, never across them: Bridge's demo reuses IDs in every account. */
  readonly id: string;
  readonly postedSec: number;
  readonly amountMilli: number;
  readonly payee: string;
  readonly pending: boolean;
};

export type AccountSet = {
  readonly accounts: readonly BankAccount[];
  /** Sentences Bridge asks to be shown, such as a bank that needs signing in to again. */
  readonly errors: readonly string[];
};

const bankAccountKey = (connectionId: string, accountId: string): string =>
  `${encodeURIComponent(connectionId)}/${encodeURIComponent(accountId)}`;

/**
 * A transaction's ID in the budget, made from the bank's, so a transaction
 * fetched twice, or by two devices, is the same record. The second insert of
 * one is dropped when they sync; that loses nothing, since both carry what the
 * bank sent, and a person's edits to it are updates, which any create keeps.
 */
export const importedTransactionID = (accountKey: string, transactionId: string): TransactionID =>
  `simplefin/${accountKey}/${encodeURIComponent(transactionId)}` as TransactionID;

/** A decimal amount as SimpleFIN writes it, such as "-33293.43", in milliunits. */
export function parseAmount(value: unknown, label: string): Result<number, ParseError> {
  if (typeof value !== "string" || !/^-?\d+(\.\d+)?$/.test(value.trim())) {
    return Err({ kind: "invalid", label });
  }
  // Exact for any amount with up to 3 decimals under about 9 billion
  const amountMilli = Math.round(Number(value) * 1000);
  return Number.isSafeInteger(amountMilli) ? Ok(amountMilli) : Err({ kind: "invalid", label });
}

const isSeconds = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

function parseTransaction(value: unknown): Result<BankTransaction, ParseError> {
  if (!isRecord(value)) return Err({ kind: "invalid", label: "transaction" });
  const id = parseString(value.id, "transaction ID");
  if (!id.ok) return id;
  if (!isSeconds(value.posted)) return Err({ kind: "invalid", label: "posted date" });
  const amountMilli = parseAmount(value.amount, "amount");
  if (!amountMilli.ok) return amountMilli;
  // Bridge sends a cleaned-up payee beside the protocol's description
  const payee =
    typeof value.payee === "string" && value.payee.trim() ? value.payee : value.description;
  return Ok({
    id: id.value,
    postedSec: value.posted,
    amountMilli: amountMilli.value,
    payee: typeof payee === "string" ? payee.trim() : "",
    pending: value.pending === true,
  });
}

function parseAccount(
  value: unknown,
  connectionNames: ReadonlyMap<string, string>,
): Result<BankAccount, ParseError> {
  if (!isRecord(value)) return Err({ kind: "invalid", label: "account" });
  const id = parseString(value.id, "account ID");
  if (!id.ok) return id;
  const connectionId = parseString(value.conn_id, "connection ID");
  if (!connectionId.ok) return connectionId;
  const name = parseString(value.name, "account name");
  if (!name.ok) return name;
  const currency = parseString(value.currency, "currency");
  if (!currency.ok) return currency;
  const balanceMilli = parseAmount(value.balance, "balance");
  if (!balanceMilli.ok) return balanceMilli;
  if (!isSeconds(value["balance-date"])) return Err({ kind: "invalid", label: "balance date" });
  const transactions =
    value.transactions === undefined
      ? Ok([])
      : parseArray(value.transactions, parseTransaction, "transactions");
  if (!transactions.ok) return transactions;
  return Ok({
    key: bankAccountKey(connectionId.value, id.value),
    name: name.value,
    connectionName: connectionNames.get(connectionId.value) ?? "",
    currency: currency.value,
    balanceMilli: balanceMilli.value,
    balanceDateSec: value["balance-date"],
    transactions: transactions.value,
  });
}

/** An account set, refused whole if any account or transaction in it is malformed. */
export function parseAccountSet(text: string): Result<AccountSet, ParseError> {
  const json = parseJSON(text, "account set");
  if (!json.ok) return json;
  if (!isRecord(json.value)) return Err({ kind: "invalid", label: "account set" });
  const set = json.value;

  const connectionNames = new Map<string, string>();
  if (Array.isArray(set.connections)) {
    for (const connection of set.connections) {
      if (!isRecord(connection)) continue;
      const { conn_id: id, name } = connection;
      if (typeof id === "string" && typeof name === "string") connectionNames.set(id, name);
    }
  }
  const accounts = parseArray(
    set.accounts,
    (account) => parseAccount(account, connectionNames),
    "accounts",
  );
  if (!accounts.ok) return accounts;
  return Ok({ accounts: accounts.value, errors: errorsOf(set) });
}

/** Bridge's errors for a person to read: `errlist` since version 2, `errors` before. */
function errorsOf(set: Record<string, unknown>): string[] {
  if (Array.isArray(set.errlist)) {
    return set.errlist.flatMap((error) =>
      isRecord(error) && typeof error.msg === "string" ? [error.msg] : [],
    );
  }
  if (Array.isArray(set.errors)) {
    return set.errors.filter((error): error is string => typeof error === "string");
  }
  return [];
}

/**
 * A transaction to insert, as `importTransactions` writes it. `payeeName` is
 * the bank's, which the import turns into a payee as it writes.
 */
export type ImportedTransaction = {
  readonly id: TransactionID;
  readonly accountId: AccountID;
  readonly date: DayKey;
  readonly payeeName: string;
  readonly cleared: true;
  readonly lines: [{ readonly categoryId: null; readonly amountMilli: number }];
  readonly imported: { readonly typed: null };
};

/**
 * The transactions to import into linked accounts: those the bank posted
 * after the balance it reported on linking, which the account's own
 * transactions already add up to. They arrive with no category, so they count
 * toward Ready to assign until one is chosen.
 */
export function bankImports(set: AccountSet, accounts: readonly Account[]): ImportedTransaction[] {
  const imports: ImportedTransaction[] = [];
  for (const account of accounts) {
    const link = account.bank;
    if (!link) continue;
    const bankAccount = set.accounts.find((candidate) => candidate.key === link.key);
    if (!bankAccount) continue;
    for (const transaction of bankAccount.transactions) {
      // Nothing promises a pending transaction keeps its ID once it posts
      if (transaction.pending || transaction.postedSec <= link.importAfterSec) continue;
      imports.push({
        id: importedTransactionID(bankAccount.key, transaction.id),
        accountId: account.id,
        date: localDayKey(new Date(transaction.postedSec * 1000)),
        payeeName: transaction.payee,
        cleared: true,
        lines: [{ categoryId: null, amountMilli: transaction.amountMilli }],
        imported: { typed: null },
      });
    }
  }
  return imports;
}

/** Bridge serves at most 90 days a request (https://beta-bridge.simplefin.org/info/developers). */
const MAX_WINDOW_SEC = 89 * 24 * 60 * 60;

/**
 * Where a fetch's window starts, in Unix seconds: from the earliest link, or
 * 89 days back if that is longer ago. Transactions fetched again are the same
 * records, so the overlap costs nothing. With nothing linked, the window is
 * empty: the fetch is only for the accounts and their balances.
 */
export function fetchStartSec(accounts: readonly Account[], nowSec: number): number {
  const linkedSec = accounts.flatMap((account) =>
    account.bank ? [account.bank.importAfterSec] : [],
  );
  const earliestSec = linkedSec.length > 0 ? Math.min(...linkedSec) : nowSec;
  return Math.max(earliestSec, nowSec - MAX_WINDOW_SEC);
}

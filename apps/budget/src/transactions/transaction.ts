import { s } from "@byearlybird/starling-client";
import type { Infer } from "@byearlybird/starling-client";
import { parseID } from "@studio/utils";
import type { Branded, DayKey, ParseError, Result } from "@studio/utils";
import type { AccountID } from "../accounts/account";
import type { Category, CategoryID } from "../categories/category";
import type { PayeeID } from "../payees/payee";

/** A transaction's ID, made by the device that recorded it. */
export type TransactionID = Branded<string, "TransactionID">;

const newTransactionID = (): TransactionID => crypto.randomUUID() as TransactionID;

/**
 * One line of a transaction: how much of it went to, or came from, a
 * category. A line with no category is money in or out of Ready to assign,
 * such as a paycheck, or an account's starting balance.
 */
const lineSchema = s.object({
  categoryId: s.nullable(s.string<CategoryID>()),
  amountMilli: s.number(),
});
export type Line = Infer<typeof lineSchema>;

/**
 * A transaction typed by hand, as it was before an import replaced it, so the
 * match can be undone (`bank/bank-sync.ts`).
 */
const typedSchema = s.object({
  createdAt: s.string(),
  date: s.string<DayKey>(),
  payee: s.string(),
  payeeId: s.optional(s.nullable(s.string<PayeeID>())),
  memo: s.string(),
  cleared: s.boolean(),
  lines: s.array(lineSchema),
});
export type Typed = Infer<typeof typedSchema>;

/**
 * Money that moved in or out of an account: negative amounts left it,
 * positive ones arrived. A split purchase has several lines. The lines are one
 * field, and the transaction's amount is their sum rather than a field of its
 * own, so an edit on one device can never leave the parts disagreeing with
 * the whole.
 */
export const transactionSchema = s.object({
  id: s.default(s.string<TransactionID>(), newTransactionID),
  createdAt: s.default(s.string(), () => new Date().toISOString()),
  accountId: s.string<AccountID>(),
  date: s.string<DayKey>(),
  /** Who it was paid to or received from (`payees/payee.ts`), or null for nobody */
  payeeId: s.optional(s.nullable(s.string<PayeeID>())),
  /**
   * The payee as text, from before payees were records of their own. Read
   * only when `payeeId` is absent (`payeeLabel`); new transactions leave it
   * empty, and saving an old one gives it a payee.
   */
  payee: s.default(s.string(), () => ""),
  memo: s.default(s.string(), () => ""),
  /** Whether the bank has it too, rather than only this budget */
  cleared: s.default(s.boolean(), () => false),
  lines: s.array(lineSchema),
  /**
   * Present on a transaction imported from the bank. `typed` is the one typed
   * by hand that it matched and replaced, or null: it gave the import its
   * lines and memo, and undoing the match brings it back.
   */
  imported: s.optional(s.object({ typed: s.nullable(typedSchema) })),
});
export type Transaction = Infer<typeof transactionSchema>;

export function parseTransactionID(value: unknown): Result<TransactionID, ParseError> {
  return parseID<TransactionID>(value, "transaction ID");
}

/** The transaction's whole amount: the sum of its lines. */
export function transactionAmount(transaction: Transaction): number {
  let amountMilli = 0;
  for (const line of transaction.lines) amountMilli += line.amountMilli;
  return amountMilli;
}

/** Newest first, and among one day's, the last recorded first. */
export function compareTransactions(left: Transaction, right: Transaction): number {
  return right.date.localeCompare(left.date) || right.createdAt.localeCompare(left.createdAt);
}

/** An account's balance, and the part of it the bank has cleared. */
export function accountBalance(
  transactions: readonly Transaction[],
  accountId: AccountID,
): { balanceMilli: number; clearedMilli: number } {
  let balanceMilli = 0;
  let clearedMilli = 0;
  for (const transaction of transactions) {
    if (transaction.accountId !== accountId) continue;
    const amountMilli = transactionAmount(transaction);
    balanceMilli += amountMilli;
    if (transaction.cleared) clearedMilli += amountMilli;
  }
  return { balanceMilli, clearedMilli };
}

/** What a transaction's money went to: its category, or the categories of a split. */
export function linesLabel(transaction: Transaction, categories: readonly Category[]): string {
  const names = transaction.lines.map((line) => {
    if (line.categoryId === null) return "Ready to assign";
    return (
      categories.find((category) => category.id === line.categoryId)?.name ?? "Unknown category"
    );
  });
  return names.length > 1 ? `Split: ${names.join(", ")}` : (names[0] ?? "No category");
}

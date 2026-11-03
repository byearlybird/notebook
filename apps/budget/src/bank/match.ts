import type { DayKey } from "@studio/utils";
import type { Transaction, TransactionID } from "../transactions/transaction";
import { transactionAmount } from "../transactions/transaction";
import type { ImportedTransaction } from "./simplefin";

/** How far apart a typed transaction's date and the bank's may be, in days: a card can take days to post. */
export const MATCH_WINDOW_DAYS = 10;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Days since 1970 for a "YYYY-MM-DD" key, read as UTC so no time zone shifts it. */
function dayNumber(day: DayKey): number {
  const [year = 0, month = 1, date = 1] = day.split("-").map(Number);
  return Date.UTC(year, month - 1, date) / DAY_MS;
}

/**
 * Whether a transaction could be the typed copy of one the bank sends: typed,
 * since imports carry `imported`, and not yet cleared, since a cleared one is
 * already the bank's, such as an account's starting balance.
 */
const isUnclearedTyped = (transaction: Transaction): boolean =>
  transaction.imported === undefined && !transaction.cleared;

/**
 * Which typed transaction each new import replaces: one in the same account,
 * for exactly the same amount, dated within MATCH_WINDOW_DAYS, and the closest
 * in date. Each is matched once. Imports are taken by date, then ID, and ties
 * between typed ones go to the lower ID, so two devices with the same records
 * choose the same matches.
 */
export function matchImports(
  imports: readonly ImportedTransaction[],
  transactions: readonly Transaction[],
): Map<TransactionID, Transaction> {
  const candidates = transactions.filter(isUnclearedTyped);
  const used = new Set<TransactionID>();
  const matches = new Map<TransactionID, Transaction>();
  const ordered = imports.toSorted(
    (left, right) => left.date.localeCompare(right.date) || left.id.localeCompare(right.id),
  );
  for (const imported of ordered) {
    const amountMilli = imported.lines[0].amountMilli;
    const importDay = dayNumber(imported.date);
    let best: { transaction: Transaction; distance: number } | undefined;
    for (const transaction of candidates) {
      if (used.has(transaction.id)) continue;
      if (transaction.accountId !== imported.accountId) continue;
      if (transactionAmount(transaction) !== amountMilli) continue;
      const distance = Math.abs(dayNumber(transaction.date) - importDay);
      if (distance > MATCH_WINDOW_DAYS) continue;
      const closer =
        best === undefined ||
        distance < best.distance ||
        (distance === best.distance && transaction.id < best.transaction.id);
      if (closer) best = { transaction, distance };
    }
    if (!best) continue;
    used.add(best.transaction.id);
    matches.set(imported.id, best.transaction);
  }
  return matches;
}

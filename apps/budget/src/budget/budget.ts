import type { Category, CategoryID } from "../categories/category";
import { addMonth, monthOf } from "../month";
import type { MonthKey } from "../month";
import type { Transaction } from "../transactions/transaction";
import { assignedAmount } from "./assignment";
import type { Assignment } from "./assignment";

/** What the budget is computed from: nothing derived is ever stored, so a merge can't leave a total stale. */
export type BudgetData = {
  readonly categories: readonly Category[];
  readonly assignments: readonly Assignment[];
  readonly transactions: readonly Transaction[];
};

/** One category's month. */
export type CategoryMonth = {
  readonly category: Category;
  /** Given to it this month */
  readonly assignedMilli: number;
  /** Spent from it this month (negative), or refunded to it (positive) */
  readonly activityMilli: number;
  /** Left to spend: what carried over, plus assigned, plus activity. Negative when overspent */
  readonly availableMilli: number;
};

export type MonthBudget = {
  readonly month: MonthKey;
  /** Money that has arrived but has no job yet. Negative when more was assigned than there is */
  readonly readyToAssignMilli: number;
  /** Every category, hidden ones too, in the order given */
  readonly categories: readonly CategoryMonth[];
};

/**
 * The budget for `month`, by the envelope rules:
 *
 * - A category's available money carries into the next month.
 * - Overspending doesn't carry: a category that ends a month below zero starts
 *   the next at zero, and the shortfall comes out of the next month's Ready to
 *   assign instead, since that money was spent from nowhere.
 * - Ready to assign is all money that arrived up to the end of `month`, less
 *   everything assigned in any month, later ones included (money promised to
 *   December isn't free in November), less the overspending of earlier months.
 * - A line with no category, or one naming a category this device doesn't
 *   know, counts toward Ready to assign.
 *
 * So for the latest month with any data, every category's available money
 * plus Ready to assign equals the sum of every account's balance.
 */
export function budgetMonth(month: MonthKey, data: BudgetData): MonthBudget {
  const known = new Set<CategoryID>(data.categories.map((category) => category.id));
  const assigned = new Map<string, number>();
  const activity = new Map<string, number>();
  const income = new Map<MonthKey, number>();
  let assignedEverMilli = 0;
  let firstMonth = month;

  for (const assignment of data.assignments) {
    if (!known.has(assignment.categoryId)) continue;
    const amountMilli = assignedAmount(assignment);
    assignedEverMilli += amountMilli;
    addTo(assigned, cellKey(assignment.month, assignment.categoryId), amountMilli);
    if (assignment.month < firstMonth) firstMonth = assignment.month;
  }
  for (const transaction of data.transactions) {
    const transactionMonth = monthOf(transaction.date);
    if (transactionMonth < firstMonth) firstMonth = transactionMonth;
    for (const line of transaction.lines) {
      if (line.categoryId !== null && known.has(line.categoryId)) {
        addTo(activity, cellKey(transactionMonth, line.categoryId), line.amountMilli);
      } else {
        addTo(income, transactionMonth, line.amountMilli);
      }
    }
  }

  // Each category's available money, month by month up to `month`
  const carried = new Map<CategoryID, number>();
  let incomeMilli = 0;
  let overspentBeforeMilli = 0;
  let rows: CategoryMonth[] = [];
  for (let current = firstMonth; current <= month; current = addMonth(current, 1)) {
    incomeMilli += income.get(current) ?? 0;
    rows = data.categories.map((category) => {
      const assignedMilli = assigned.get(cellKey(current, category.id)) ?? 0;
      const activityMilli = activity.get(cellKey(current, category.id)) ?? 0;
      const availableMilli = (carried.get(category.id) ?? 0) + assignedMilli + activityMilli;
      return { category, assignedMilli, activityMilli, availableMilli };
    });
    if (current === month) break;
    for (const row of rows) {
      if (row.availableMilli < 0) overspentBeforeMilli -= row.availableMilli;
      carried.set(row.category.id, Math.max(row.availableMilli, 0));
    }
  }

  return {
    month,
    readyToAssignMilli: incomeMilli - assignedEverMilli - overspentBeforeMilli,
    categories: rows,
  };
}

const cellKey = (month: MonthKey, categoryId: CategoryID): string => `${month}:${categoryId}`;

function addTo<K>(totals: Map<K, number>, key: K, amountMilli: number): void {
  totals.set(key, (totals.get(key) ?? 0) + amountMilli);
}

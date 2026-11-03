import { absurd } from "@studio/utils";
import { formatMoney } from "../money";
import type { CategoryMonth } from "./budget";

/** How a category's month is going: what it had to spend, and how much of that is gone. */
export type Spending =
  /** Nothing to spend and nothing spent */
  | { readonly kind: "empty" }
  /** Money to spend, none spent yet */
  | { readonly kind: "unspent" }
  /** Some of what it had is spent */
  | { readonly kind: "spending"; readonly spentMilli: number; readonly ofMilli: number }
  /** Everything it had is spent, and no more */
  | { readonly kind: "spent" }
  /** More is spent than it had */
  | { readonly kind: "overspent"; readonly overMilli: number };

/**
 * A row's spending. What it had is what's available plus what was spent, so
 * money carried over counts as well as money assigned. Activity is net, so a
 * month whose refunds outweigh its spending counts as nothing spent.
 */
export function spendingOf(row: Pick<CategoryMonth, "activityMilli" | "availableMilli">): Spending {
  const spentMilli = Math.max(-row.activityMilli, 0);
  if (row.availableMilli < 0) return { kind: "overspent", overMilli: -row.availableMilli };
  if (spentMilli === 0) return row.availableMilli > 0 ? { kind: "unspent" } : { kind: "empty" };
  if (row.availableMilli === 0) return { kind: "spent" };
  return { kind: "spending", spentMilli, ofMilli: row.availableMilli + spentMilli };
}

/** The share of what it had that is left, from 0 to 1, which its bar fills. */
export function shareLeft(spending: Spending): number {
  switch (spending.kind) {
    case "empty":
    case "spent":
    case "overspent":
      return 0;
    case "unspent":
      return 1;
    case "spending":
      return 1 - spending.spentMilli / spending.ofMilli;
    default:
      return absurd(spending);
  }
}

/** A few words for beside the category's name, or null when there's nothing to say. */
export function spendingLabel(spending: Spending): string | null {
  switch (spending.kind) {
    case "empty":
    case "unspent":
      return null;
    case "spending":
      return `Spent ${formatMoney(spending.spentMilli)} of ${formatMoney(spending.ofMilli)}`;
    case "spent":
      return "All spent";
    case "overspent":
      return `Overspent by ${formatMoney(spending.overMilli)}`;
    default:
      return absurd(spending);
  }
}

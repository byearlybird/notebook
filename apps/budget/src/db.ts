import { collection, openClient, sqliteStorage } from "@byearlybird/starling-client";
import type { Client, Space } from "@byearlybird/starling-client";
import type { AppIdentity } from "@studio/app";
import { accountSchema } from "./accounts/account";
import { bankConnectionSchema } from "./bank/connection";
import { assignmentSchema } from "./budget/assignment";
import { categorySchema } from "./categories/category";
import { payeeSchema } from "./payees/payee";
import { transactionSchema } from "./transactions/transaction";

/**
 * The app's collections, read whole: a household's budget holds a few
 * thousand transactions a year, which the budget sums in memory
 * (`budget/budget.ts`).
 */
export const collections = {
  accounts: collection({ schema: accountSchema, key: "id" }),
  categories: collection({ schema: categorySchema, key: "id" }),
  transactions: collection({ schema: transactionSchema, key: "id" }),
  payees: collection({ schema: payeeSchema, key: "id" }),
  assignments: collection({ schema: assignmentSchema, key: "id" }),
  bankConnections: collection({ schema: bankConnectionSchema, key: "id" }),
};

export type BudgetSpace = Space<typeof collections>;
export type BudgetClient = Client<typeof collections>;

export const BUDGET_APP: AppIdentity = { name: "Budget", data: "budget" };

/** Opens the budget on this device, which syncs once the user signs in and unlocks it. */
export function openBudget(): Promise<BudgetClient> {
  // A new file since sync moved to the record store, so devices start empty; the log-era
  // `budget.sqlite3` is left as it was (docs/decisions/record-store.md).
  return openClient({
    name: "budget",
    collections,
    storage: sqliteStorage({ name: "budget-records" }),
  });
}

import { useClient } from "@byearlybird/starling-react";
import { useLiveQuery } from "@studio/app";
import { sortAccounts } from "./accounts/account";
import type { Account, AccountID } from "./accounts/account";
import type { Assignment } from "./budget/assignment";
import { sortCategories } from "./categories/category";
import type { Category } from "./categories/category";
import type { BudgetClient, BudgetSpace } from "./db";
import { sortPayees } from "./payees/payee";
import type { Payee } from "./payees/payee";
import type { Transaction } from "./transactions/transaction";

/** The app's data, from the ClientProvider that main.tsx opens. */
export function useBudgetSpace(): BudgetSpace {
  return useClient<BudgetClient>().space;
}

export type Everything = {
  accounts: Account[];
  categories: Category[];
  assignments: Assignment[];
  transactions: Transaction[];
};

/**
 * Every record, kept current; undefined while it loads. The budget of any
 * month depends on every month before it, so it is computed from all of it.
 */
export function useEverything(): Everything | undefined {
  return useLiveQuery(
    useBudgetSpace(),
    async (tx) => ({
      accounts: sortAccounts(await tx.query("accounts")),
      categories: sortCategories(await tx.query("categories")),
      assignments: await tx.query("assignments"),
      transactions: await tx.query("transactions"),
    }),
    [],
  );
}

/**
 * One account with every category and payee and the account's transactions, kept
 * current; undefined while it loads, and null once the account is gone.
 */
export function useRegister(accountId: AccountID):
  | {
      account: Account;
      categories: Category[];
      payees: Payee[];
      transactions: Transaction[];
    }
  | null
  | undefined {
  return useLiveQuery(
    useBudgetSpace(),
    async (tx) => {
      const account = await tx.get("accounts", accountId);
      if (!account) return null;
      return {
        account,
        categories: sortCategories(await tx.query("categories")),
        payees: sortPayees(await tx.query("payees")),
        transactions: await tx.query("transactions", { where: { accountId } }),
      };
    },
    [accountId],
  );
}

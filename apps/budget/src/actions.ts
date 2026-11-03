import type { Transaction } from "@byearlybird/starling-client";
import { absurd, localDayKey } from "@studio/utils";
import type { Account, AccountKind, BankLink } from "./accounts/account";
import { assignmentID } from "./budget/assignment";
import type { CategoryID } from "./categories/category";
import type { BudgetSpace, collections } from "./db";
import type { MonthKey } from "./month";
import { derivedPayeeID, payeeNamed } from "./payees/payee";
import type { PayeeID } from "./payees/payee";

/** A transaction on the budget's data, as `space.transaction` hands one over. */
export type BudgetTx = Transaction<typeof collections>;

/**
 * The payee going by this name, created if none does; null for a blank name.
 * A new payee takes the ID derived from its name, so two devices that create
 * it offline end up with one payee. When that ID is taken by a payee since
 * renamed, typing its old name finds it again; when it was deleted, which
 * frees no ID, the new payee takes a random one.
 */
export async function ensurePayee(tx: BudgetTx, name: string): Promise<PayeeID | null> {
  const trimmed = name.trim();
  if (trimmed === "") return null;
  const named = payeeNamed(await tx.query("payees"), trimmed);
  if (named) return named.id;
  const derived = derivedPayeeID(trimmed);
  const state = await tx.state("payees", derived);
  switch (state.kind) {
    case "absent":
      await tx.insert("payees", { id: derived, name: trimmed });
      return derived;
    case "live":
      return derived;
    case "deleted":
      return (await tx.insert("payees", { name: trimmed })).id;
    default:
      return absurd(state);
  }
}

/**
 * The assignment for a category's month, created if there is none yet. The
 * create carries no amount (see `assignmentSchema`): two devices that each
 * create it under the same ID lose nothing when the second create is dropped.
 */
async function ensureAssignment(tx: BudgetTx, month: MonthKey, categoryId: CategoryID) {
  const id = assignmentID(month, categoryId);
  const state = await tx.state("assignments", id);
  if (state.kind === "deleted") throw new Error(`Assignment ${id} was deleted, which nothing does`);
  if (state.kind === "absent") await tx.insert("assignments", { id, month, categoryId });
  return id;
}

/**
 * Sets what a category is given in a month, as a person types it. Two devices
 * setting it at once keep the later one; moves after it in the server's order
 * add to it.
 */
export function setAssigned(
  space: BudgetSpace,
  month: MonthKey,
  categoryId: CategoryID,
  amountMilli: number,
): Promise<void> {
  return space.transaction(async (tx) => {
    const id = await ensureAssignment(tx, month, categoryId);
    // An absent amount always differs from a set one, so this always records a change
    await tx.update("assignments", id, { amountMilli });
  });
}

/**
 * Moves money between two categories' assignments in a month, such as to
 * cover overspending. It adds and subtracts rather than writing new totals,
 * so moves made on two devices at once all count. Both sides change in one
 * transaction, so no device ever sees the money in both places or in neither.
 */
export function moveAssigned(
  space: BudgetSpace,
  month: MonthKey,
  move: { fromId: CategoryID; toId: CategoryID; amountMilli: number },
): Promise<void> {
  return space.transaction(async (tx) => {
    const fromId = await ensureAssignment(tx, month, move.fromId);
    const toId = await ensureAssignment(tx, month, move.toId);
    await tx.increment("assignments", fromId, { amountMilli: -move.amountMilli });
    await tx.increment("assignments", toId, { amountMilli: move.amountMilli });
  });
}

/**
 * Opens an account with what it holds today, recorded as a transaction into
 * Ready to assign, so the balance is always the sum of transactions. One
 * opened from a bank account is linked to it, starting from the balance the
 * bank reported.
 */
export function openAccount(
  space: BudgetSpace,
  opening: { name: string; kind: AccountKind; startingBalanceMilli: number; bank?: BankLink },
): Promise<Account> {
  return space.transaction(async (tx) => {
    const account = await tx.insert("accounts", {
      name: opening.name,
      kind: opening.kind,
      ...(opening.bank && { bank: opening.bank }),
    });
    await tx.insert("transactions", {
      accountId: account.id,
      date: localDayKey(new Date()),
      payeeId: await ensurePayee(tx, "Starting balance"),
      cleared: true,
      lines: [{ categoryId: null, amountMilli: opening.startingBalanceMilli }],
    });
    return account;
  });
}

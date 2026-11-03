import { postToAi } from "@studio/app/ai";
import { ensurePayee } from "../actions";
import { atom, Err, isRecord, Ok, parseJSON } from "@studio/utils";
import type { Result } from "@studio/utils";
import { payeeNameKey } from "../payees/payee";
import type { PayeeID } from "../payees/payee";
import type { AccountID } from "../accounts/account";
import type { BudgetSpace } from "../db";
import { SIMPLEFIN_CONNECTION } from "./connection";
import { transactionAmount } from "../transactions/transaction";
import type { Transaction, TransactionID, Typed } from "../transactions/transaction";
import { matchImports } from "./match";
import { bankImports, fetchStartSec, parseAccountSet } from "./simplefin";
import type { AccountSet, BankAccount, ImportedTransaction } from "./simplefin";

/**
 * What this device last heard from SimpleFIN Bridge. The account set isn't
 * stored: the transactions it imports are, and the rest is only for linking
 * accounts, so it is fetched again rather than kept stale.
 */
export type BankSync =
  | { readonly kind: "idle" }
  | { readonly kind: "syncing" }
  | {
      readonly kind: "synced";
      readonly set: AccountSet;
      readonly counts: ImportCounts;
      readonly atMs: number;
    }
  | { readonly kind: "failed"; readonly error: string };

export const $bankSync = atom<BankSync>({ kind: "idle" });

/** The `error` the Worker sends with a failure, if the body is one. */
function errorOf(body: string): string | null {
  const json = parseJSON(body, "error");
  const value = json.ok ? json.value : null;
  return isRecord(value) && typeof value.error === "string" ? value.error : null;
}

/** Claims the access URL a setup token holds, through the ai Worker. The error is a sentence to show. */
async function claimAccessURL(token: string): Promise<Result<string, string>> {
  const reply = await postToAi("simplefin/claim", { token: token.trim() });
  if (!reply.ok) return reply;
  const { ok, status, body } = reply.value;
  if (!ok) return Err(errorOf(body) ?? `Couldn't connect (${status})`);
  const json = parseJSON(body, "reply");
  const value = json.ok ? json.value : null;
  return isRecord(value) && typeof value.accessUrl === "string"
    ? Ok(value.accessUrl)
    : Err("SimpleFIN Bridge sent no access URL");
}

async function fetchAccountSet(
  accessUrl: string,
  startDateSec: number,
): Promise<Result<AccountSet, string>> {
  const reply = await postToAi("simplefin/accounts", { accessUrl, startDate: startDateSec });
  if (!reply.ok) return reply;
  const { ok, status, body } = reply.value;
  if (!ok) return Err(errorOf(body) ?? `Couldn't reach your bank (${status})`);
  const set = parseAccountSet(body);
  return set.ok ? set : Err("SimpleFIN Bridge sent accounts the budget can't read");
}

/** Sets the access URL, or clears it to disconnect (see `bankConnectionSchema`). */
function setAccessURL(space: BudgetSpace, accessUrl: string | null): Promise<void> {
  return space.transaction(async (tx) => {
    const state = await tx.state("bankConnections", SIMPLEFIN_CONNECTION);
    if (state.kind === "deleted")
      throw new Error("The bank connection was deleted, which nothing does");
    if (state.kind === "absent") {
      await tx.insert("bankConnections", { id: SIMPLEFIN_CONNECTION, accessUrl: null });
    }
    await tx.update("bankConnections", SIMPLEFIN_CONNECTION, { accessUrl });
  });
}

/** Claims a setup token and keeps its access URL, then fetches the accounts to link. */
export async function connectBank(
  space: BudgetSpace,
  token: string,
): Promise<Result<void, string>> {
  const accessUrl = await claimAccessURL(token);
  if (!accessUrl.ok) return accessUrl;
  await setAccessURL(space, accessUrl.value);
  await syncBank(space);
  return Ok(undefined);
}

/** Forgets the access URL. Linked accounts keep what they imported, and stop importing. */
export async function disconnectBank(space: BudgetSpace): Promise<void> {
  await space.transaction(async (tx) => {
    for (const account of await tx.query("accounts")) {
      if (account.bank) await tx.update("accounts", account.id, { bank: null });
    }
  });
  await setAccessURL(space, null);
  $bankSync.set({ kind: "idle" });
}

/** What one sync wrote. */
export type ImportCounts = { readonly importedCount: number; readonly matchedCount: number };

/**
 * Inserts the bank's new transactions into linked accounts, in one
 * transaction. One already here, or deleted here, is left as it is, so
 * fetching twice imports nothing twice and a deleted import stays deleted.
 *
 * Each import is given a payee for the bank's name, created if there is none.
 * A new import that matches one typed by hand (`matchImports`) replaces it:
 * the import is created as the bank sent it, then given the typed one's lines
 * and memo by an update, and the typed one is deleted. Created that way, the
 * match survives the import's create being dropped because another device
 * imported it too, and two devices that make the same match write the same
 * thing (docs/decisions/budget-bank-sync.md).
 */
export function importTransactions(space: BudgetSpace, set: AccountSet): Promise<ImportCounts> {
  return space.transaction(async (tx) => {
    const fresh: ImportedTransaction[] = [];
    for (const transaction of bankImports(set, await tx.query("accounts"))) {
      if ((await tx.state("transactions", transaction.id)).kind === "absent")
        fresh.push(transaction);
    }
    const matches = matchImports(fresh, await tx.query("transactions"));
    // Banks repeat names, and each payee lookup reads every payee, so each name is looked up once
    const payeeIds = new Map<string, PayeeID | null>();
    for (const { payeeName, ...transaction } of fresh) {
      const nameKey = payeeNameKey(payeeName);
      let payeeId = payeeIds.get(nameKey);
      if (payeeId === undefined) {
        // A payee for the bank's name, the same one on every device (see `ensurePayee`)
        payeeId = await ensurePayee(tx, payeeName);
        payeeIds.set(nameKey, payeeId);
      }
      await tx.insert("transactions", { ...transaction, payeeId });
      const typed = matches.get(transaction.id);
      if (!typed) continue;
      await tx.update("transactions", transaction.id, {
        lines: typed.lines,
        memo: typed.memo,
        imported: { typed: typedOf(typed) },
      });
      await tx.delete("transactions", typed.id);
    }
    return { importedCount: fresh.length, matchedCount: matches.size };
  });
}

const typedOf = (transaction: Transaction): Typed => ({
  createdAt: transaction.createdAt,
  date: transaction.date,
  payee: transaction.payee,
  payeeId: transaction.payeeId ?? null,
  memo: transaction.memo,
  cleared: transaction.cleared,
  lines: transaction.lines,
});

/**
 * Undoes a match: the typed transaction comes back, under a new ID since its
 * old one was deleted, and the import goes back to what the bank sent, with no
 * category. The import stays, so later syncs don't match it again.
 */
export function undoMatch(space: BudgetSpace, importId: TransactionID): Promise<void> {
  return space.transaction(async (tx) => {
    const imported = await tx.get("transactions", importId);
    const typed = imported?.imported?.typed;
    if (!imported || !typed) return;
    await tx.insert("transactions", { accountId: imported.accountId, ...typed });
    await tx.update("transactions", importId, {
      lines: [{ categoryId: null, amountMilli: transactionAmount(imported) }],
      memo: "",
      imported: { typed: null },
    });
  });
}

/**
 * Fetches every connected account and imports into the linked ones. Bridge
 * expects 24 requests a day or fewer, so this runs when someone asks.
 */
export async function syncBank(space: BudgetSpace): Promise<void> {
  const connection = await space.get("bankConnections", SIMPLEFIN_CONNECTION);
  if (!connection?.accessUrl) return;
  $bankSync.set({ kind: "syncing" });
  const accounts = await space.query("accounts");
  const set = await fetchAccountSet(
    connection.accessUrl,
    fetchStartSec(accounts, Math.floor(Date.now() / 1000)),
  );
  if (!set.ok) {
    $bankSync.set({ kind: "failed", error: set.error });
    return;
  }
  const counts = await importTransactions(space, set.value);
  $bankSync.set({ kind: "synced", set: set.value, counts, atMs: Date.now() });
}

/**
 * Links a budget account to a bank account, or unlinks the bank account with
 * null. Only one budget account imports from a bank account, so linking moves
 * the link from any other. Transactions the bank posted after its current
 * balance are imported from now on; the budget account's own make up the
 * rest, so the two balances should agree on linking.
 */
export function linkBankAccount(
  space: BudgetSpace,
  bankAccount: BankAccount,
  accountId: AccountID | null,
): Promise<void> {
  return space.transaction(async (tx) => {
    for (const account of await tx.query("accounts")) {
      if (account.bank?.key === bankAccount.key && account.id !== accountId) {
        await tx.update("accounts", account.id, { bank: null });
      }
    }
    if (accountId === null) return;
    const account = await tx.get("accounts", accountId);
    // Linking again would move the start of its imports, skipping what posted in between
    if (!account || account.bank?.key === bankAccount.key) return;
    await tx.update("accounts", accountId, {
      bank: { key: bankAccount.key, importAfterSec: bankAccount.balanceDateSec },
    });
  });
}

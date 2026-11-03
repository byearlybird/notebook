import { httpRelay } from "@byearlybird/starling-client";
import { memoryStorage, openSpace } from "@byearlybird/starling-client/testing";
import { expect, test } from "vite-plus/test";
import { openAccount } from "../src/actions";
import type { AccountID } from "../src/accounts/account";
import { importTransactions, linkBankAccount } from "../src/bank/bank-sync";
import { fetchStartSec, parseAccountSet, parseAmount } from "../src/bank/simplefin";
import type { AccountSet } from "../src/bank/simplefin";
import type { CategoryID } from "../src/categories/category";
import { collections } from "../src/db";
import { accountBalance } from "../src/transactions/transaction";

const BALANCE_DATE = 1_793_750_400;
const DAY = 24 * 60 * 60;

/** An account set shaped like SimpleFIN Bridge's demo, which reuses transaction IDs across accounts. */
const bridgeReply = (transactions: object[]) =>
  JSON.stringify({
    errlist: [{ code: "con.auth", msg: "Sign in to Demo Bank again", conn_id: "CON-DEMO" }],
    connections: [{ conn_id: "CON-DEMO", name: "SimpleFIN Demo", org_id: "demo", sfin_url: "x" }],
    accounts: [
      {
        id: "Demo Checking",
        name: "SimpleFIN Checking",
        conn_id: "CON-DEMO",
        currency: "USD",
        balance: "25584.47",
        "available-balance": "25584.47",
        "balance-date": BALANCE_DATE,
        holdings: [],
        transactions,
      },
      {
        id: "Demo Savings",
        name: "SimpleFIN Savings",
        conn_id: "CON-DEMO",
        currency: "USD",
        balance: "115105.51",
        "balance-date": BALANCE_DATE,
        transactions,
      },
    ],
  });

const set = (transactions: object[]): AccountSet => {
  const parsed = parseAccountSet(bridgeReply(transactions));
  if (!parsed.ok) throw new Error("The fixture should parse");
  return parsed.value;
};

const openTestSpace = () =>
  openSpace({
    storage: memoryStorage(),
    relay: httpRelay({ url: "http://localhost/relay/" }),
    collections,
  });

test("amounts read exactly, in milliunits", () => {
  expect(parseAmount("-33293.43", "amount")).toEqual({ ok: true, value: -33_293_430 });
  expect(parseAmount("0.1", "amount")).toEqual({ ok: true, value: 100 });
  expect(parseAmount("12", "amount")).toEqual({ ok: true, value: 12_000 });
  for (const bad of ["", "1e3", "$5.00", "1,000.00", 5])
    expect(parseAmount(bad, "amount").ok).toBe(false);
});

test("an account set reads Bridge's payee, errors and connection names", () => {
  const parsed = set([
    { id: "1", posted: BALANCE_DATE + 60, amount: "-25.50", description: "BAIT", payee: "John's" },
    { id: "2", posted: BALANCE_DATE + 120, amount: "100.00", description: "Paycheck" },
  ]);
  expect(parsed.errors).toEqual(["Sign in to Demo Bank again"]);
  const checking = parsed.accounts[0];
  expect(checking?.connectionName).toBe("SimpleFIN Demo");
  expect(checking?.balanceMilli).toBe(25_584_470);
  expect(checking?.transactions.map((transaction) => transaction.payee)).toEqual([
    "John's",
    "Paycheck",
  ]);
});

test("a malformed transaction refuses the whole set", () => {
  expect(parseAccountSet(bridgeReply([{ id: "1", posted: 1, amount: "lots" }])).ok).toBe(false);
  expect(parseAccountSet("<html>").ok).toBe(false);
});

test("the fetch window starts at the earliest link, and no more than 89 days back", () => {
  const now = BALANCE_DATE + 10 * DAY;
  const linked = (importAfterSec: number) => ({
    id: "a" as AccountID,
    createdAt: "",
    name: "",
    kind: "checking" as const,
    bank: { key: "k", importAfterSec },
  });
  expect(fetchStartSec([], now)).toBe(now);
  expect(fetchStartSec([linked(BALANCE_DATE), linked(BALANCE_DATE + DAY)], now)).toBe(BALANCE_DATE);
  expect(fetchStartSec([linked(0)], now)).toBe(now - 89 * DAY);
});

test("an account opened from the bank imports only what posted after its balance, once", async () => {
  const space = await openTestSpace();
  const fetched = set([
    { id: "1", posted: BALANCE_DATE - 60, amount: "-10.00", description: "In the balance" },
    { id: "2", posted: BALANCE_DATE + 60, amount: "-25.50", description: "Bait" },
    { id: "3", posted: 0, amount: "-4.00", description: "Coffee", pending: true },
  ]);
  const bankAccount = fetched.accounts[0];
  if (!bankAccount) throw new Error("The fixture has a checking account");
  const account = await openAccount(space, {
    name: bankAccount.name,
    kind: "checking",
    startingBalanceMilli: bankAccount.balanceMilli,
    bank: { key: bankAccount.key, importAfterSec: bankAccount.balanceDateSec },
  });

  expect(await importTransactions(space, fetched)).toEqual({ importedCount: 1, matchedCount: 0 });
  expect((await importTransactions(space, fetched)).importedCount).toBe(0);

  const transactions = await space.query("transactions");
  expect(accountBalance(transactions, account.id).balanceMilli).toBe(25_584_470 - 25_500);
  await space.close();
});

test("a deleted import stays deleted, and a categorized one keeps its category", async () => {
  const space = await openTestSpace();
  const fetched = set([
    { id: "1", posted: BALANCE_DATE + 60, amount: "-25.50", description: "Bait" },
    { id: "2", posted: BALANCE_DATE + 120, amount: "-115.50", description: "Groceries" },
  ]);
  const account = await openAccount(space, {
    name: "Checking",
    kind: "checking",
    startingBalanceMilli: 0,
  });
  const checking = fetched.accounts[0];
  if (!checking) throw new Error("The fixture has a checking account");
  // Linked rather than opened from the bank: imports start from the bank's balance date all the same
  await linkBankAccount(space, checking, account.id);
  await importTransactions(space, fetched);

  const [bait, groceries] = (await space.query("transactions"))
    .filter((transaction) => transaction.payee !== "Starting balance")
    .toSorted(
      (left, right) => left.date.localeCompare(right.date) || left.payee.localeCompare(right.payee),
    );
  if (!bait || !groceries) throw new Error("Both should have imported");
  await space.delete("transactions", bait.id);
  await space.update("transactions", groceries.id, {
    lines: [{ categoryId: "groceries" as CategoryID, amountMilli: -115_500 }],
  });

  expect((await importTransactions(space, fetched)).importedCount).toBe(0);
  expect(await space.get("transactions", bait.id)).toBeUndefined();
  expect((await space.get("transactions", groceries.id))?.lines[0]?.categoryId).toBe("groceries");
  await space.close();
});

test("linking a bank account to a second budget account moves the link", async () => {
  const space = await openTestSpace();
  const checking = set([]).accounts[0];
  if (!checking) throw new Error("The fixture has a checking account");
  const first = await openAccount(space, {
    name: "First",
    kind: "checking",
    startingBalanceMilli: 0,
  });
  const second = await openAccount(space, {
    name: "Second",
    kind: "checking",
    startingBalanceMilli: 0,
  });

  await linkBankAccount(space, checking, first.id);
  await linkBankAccount(space, checking, second.id);

  expect((await space.get("accounts", first.id))?.bank).toBeNull();
  expect((await space.get("accounts", second.id))?.bank?.key).toBe(checking.key);
  await space.close();
});

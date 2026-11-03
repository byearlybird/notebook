import { httpRelay } from "@byearlybird/starling-client";
import { memoryStorage, openSpace } from "@byearlybird/starling-client/testing";
import type { DayKey } from "@studio/utils";
import { expect, test } from "vite-plus/test";
import type { AccountID } from "../src/accounts/account";
import { openAccount } from "../src/actions";
import { importTransactions, undoMatch } from "../src/bank/bank-sync";
import { matchImports } from "../src/bank/match";
import { importedTransactionID, parseAccountSet } from "../src/bank/simplefin";
import type { AccountSet, ImportedTransaction } from "../src/bank/simplefin";
import type { CategoryID } from "../src/categories/category";
import { collections } from "../src/db";
import type { Transaction, TransactionID } from "../src/transactions/transaction";

const CHECKING = "checking" as AccountID;
const GROCERIES = "groceries" as CategoryID;

const typed = (
  id: string,
  fields: { date: string; amountMilli: number; accountId?: AccountID; cleared?: boolean },
): Transaction => ({
  id: id as TransactionID,
  createdAt: "2026-11-01T00:00:00.000Z",
  accountId: fields.accountId ?? CHECKING,
  date: fields.date as DayKey,
  payee: "Corner Market",
  memo: "",
  cleared: fields.cleared ?? false,
  lines: [{ categoryId: GROCERIES, amountMilli: fields.amountMilli }],
});

const imported = (id: string, date: string, amountMilli: number): ImportedTransaction => ({
  id: id as TransactionID,
  accountId: CHECKING,
  date: date as DayKey,
  payeeName: "CORNER MARKET",
  cleared: true,
  lines: [{ categoryId: null, amountMilli }],
  imported: { typed: null },
});

const matchedIds = (matches: Map<TransactionID, Transaction>) =>
  Object.fromEntries([...matches].map(([importId, match]) => [importId, match.id]));

test("an import matches a typed transaction for the same amount, closest in date", () => {
  const matches = matchImports(
    [imported("x", "2026-11-05", -42_180)],
    [
      typed("far", { date: "2026-11-12", amountMilli: -42_180 }),
      typed("near", { date: "2026-11-03", amountMilli: -42_180 }),
      typed("other-amount", { date: "2026-11-05", amountMilli: -42_190 }),
    ],
  );
  expect(matchedIds(matches)).toEqual({ x: "near" });
});

test("nothing outside the window, another account, cleared or imported matches", () => {
  const importedAlready: Transaction = {
    ...typed("imported", { date: "2026-11-05", amountMilli: -42_180 }),
    imported: { typed: null },
  };
  const matches = matchImports(
    [imported("x", "2026-11-20", -42_180)],
    [
      typed("too-early", { date: "2026-11-09", amountMilli: -42_180 }),
      typed("savings", { date: "2026-11-20", amountMilli: -42_180, accountId: "s" as AccountID }),
      typed("cleared", { date: "2026-11-20", amountMilli: -42_180, cleared: true }),
      importedAlready,
    ],
  );
  expect(matches.size).toBe(0);
  // Ten days apart still matches
  expect(
    matchImports(
      [imported("x", "2026-11-20", -42_180)],
      [typed("t", { date: "2026-11-10", amountMilli: -42_180 })],
    ).size,
  ).toBe(1);
});

test("each typed transaction matches once, and ties go the same way whatever the order", () => {
  const imports = [imported("b", "2026-11-05", -5_000), imported("a", "2026-11-05", -5_000)];
  const transactions = [
    typed("t2", { date: "2026-11-05", amountMilli: -5_000 }),
    typed("t1", { date: "2026-11-05", amountMilli: -5_000 }),
  ];
  const expected = { a: "t1", b: "t2" };
  expect(matchedIds(matchImports(imports, transactions))).toEqual(expected);
  expect(matchedIds(matchImports(imports.toReversed(), transactions.toReversed()))).toEqual(
    expected,
  );
  expect(matchImports(imports, transactions.slice(0, 1)).size).toBe(1);
});

const BALANCE_DATE = 1_793_750_400;
/** Noon UTC, two days after the balance date, which is the same day in every US time zone. */
const POSTED = BALANCE_DATE + 2 * 24 * 60 * 60 + 12 * 60 * 60;

const bridgeSet = (): AccountSet => {
  const parsed = parseAccountSet(
    JSON.stringify({
      errlist: [],
      connections: [],
      accounts: [
        {
          id: "Demo Checking",
          name: "Checking",
          conn_id: "CON-DEMO",
          currency: "USD",
          balance: "1000.00",
          "balance-date": BALANCE_DATE,
          transactions: [{ id: "t1", posted: POSTED, amount: "-42.18", description: "MARKET" }],
        },
      ],
    }),
  );
  if (!parsed.ok) throw new Error("The fixture should parse");
  return parsed.value;
};

/** A budget with a checking account linked to the fixture's, and a purchase typed by hand. */
async function budgetWithTypedPurchase() {
  const space = await openSpace({
    storage: memoryStorage(),
    relay: httpRelay({ url: "http://localhost/relay/" }),
    collections,
  });
  const bankAccount = bridgeSet().accounts[0];
  if (!bankAccount) throw new Error("The fixture has an account");
  const account = await openAccount(space, {
    name: "Checking",
    kind: "checking",
    startingBalanceMilli: bankAccount.balanceMilli,
    bank: { key: bankAccount.key, importAfterSec: BALANCE_DATE },
  });
  const purchase = await space.insert("transactions", {
    accountId: account.id,
    date: new Date(POSTED * 1000).toISOString().slice(0, 10) as DayKey,
    payee: "Corner Market",
    memo: "Snacks",
    lines: [{ categoryId: GROCERIES, amountMilli: -42_180 }],
  });
  const importId = importedTransactionID(bankAccount.key, "t1");
  return { space, purchase, importId };
}

test("a match replaces the typed transaction with the import, keeping its category", async () => {
  const { space, purchase, importId } = await budgetWithTypedPurchase();

  expect(await importTransactions(space, bridgeSet())).toEqual({
    importedCount: 1,
    matchedCount: 1,
  });

  expect(await space.get("transactions", purchase.id)).toBeUndefined();
  const match = await space.get("transactions", importId);
  expect(match?.lines).toEqual(purchase.lines);
  expect(match?.memo).toBe("Snacks");
  // The bank's payee, which the import created
  expect(match?.payeeId && (await space.get("payees", match.payeeId))?.name).toBe("MARKET");
  expect(match?.cleared).toBe(true);
  expect(match?.imported?.typed?.payee).toBe("Corner Market");
  await space.close();
});

test("a match holds when another device imported the same transaction first", async () => {
  const { space, purchase, importId } = await budgetWithTypedPurchase();
  await importTransactions(space, bridgeSet());

  // The phone, which hadn't seen the typed purchase, imported it unmatched, and reached the
  // server first: its create wins, and this device's create is dropped
  const bankOnly = (await space.get("transactions", importId)) ?? {};
  await space.receive({
    kind: "create",
    collection: "transactions",
    entityID: importId,
    value: {
      ...bankOnly,
      lines: [{ categoryId: null, amountMilli: -42_180 }],
      memo: "",
      imported: { typed: null },
    },
  });

  expect((await space.get("transactions", importId))?.lines).toEqual(purchase.lines);
  expect(await space.get("transactions", purchase.id)).toBeUndefined();
  await space.close();
});

test("undoing a match brings the typed transaction back, and later syncs leave it", async () => {
  const { space, importId } = await budgetWithTypedPurchase();
  await importTransactions(space, bridgeSet());

  await undoMatch(space, importId);

  const transactions = await space.query("transactions");
  const restored = transactions.find((transaction) => transaction.payee === "Corner Market");
  expect(restored?.lines).toEqual([{ categoryId: GROCERIES, amountMilli: -42_180 }]);
  expect(restored?.memo).toBe("Snacks");
  expect(restored?.imported).toBeUndefined();
  const bank = await space.get("transactions", importId);
  expect(bank?.lines).toEqual([{ categoryId: null, amountMilli: -42_180 }]);
  expect(bank?.imported).toEqual({ typed: null });

  expect(await importTransactions(space, bridgeSet())).toEqual({
    importedCount: 0,
    matchedCount: 0,
  });
  await space.close();
});

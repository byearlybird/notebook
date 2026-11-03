import { httpRelay } from "@byearlybird/starling-client";
import { memoryStorage, openSpace } from "@byearlybird/starling-client/testing";
import { expect, test } from "vite-plus/test";
import { ensurePayee, openAccount } from "../src/actions";
import { importTransactions } from "../src/bank/bank-sync";
import { parseAccountSet } from "../src/bank/simplefin";
import { collections } from "../src/db";
import { derivedPayeeID, payeeLabel } from "../src/payees/payee";

const openTestSpace = () =>
  openSpace({
    storage: memoryStorage(),
    relay: httpRelay({ url: "http://localhost/relay/" }),
    collections,
  });

test("a name finds its payee whatever its case and spacing, and a blank one is no payee", async () => {
  const space = await openTestSpace();
  const first = await space.transaction((tx) => ensurePayee(tx, "Corner Market"));
  const again = await space.transaction((tx) => ensurePayee(tx, "  corner   MARKET "));
  expect(again).toBe(first);
  expect(await space.transaction((tx) => ensurePayee(tx, "  "))).toBeNull();
  expect((await space.query("payees")).map((payee) => payee.name)).toEqual(["Corner Market"]);
  await space.close();
});

test("two devices that create the same payee offline end up with one", async () => {
  const space = await openTestSpace();
  const id = await space.transaction((tx) => ensurePayee(tx, "Corner Market"));
  // The other device's create reaches the server first: it wins, and this one's is dropped
  await space.receive({
    kind: "create",
    collection: "payees",
    entityID: derivedPayeeID("corner market"),
    value: { id: derivedPayeeID("corner market"), createdAt: "", name: "corner market" },
  });
  expect(id).toBe(derivedPayeeID("corner market"));
  expect(await space.query("payees")).toHaveLength(1);
  await space.close();
});

test("a renamed payee keeps its transactions, and a deleted one's name can be used again", async () => {
  const space = await openTestSpace();
  const id = await space.transaction((tx) => ensurePayee(tx, "Corner Market"));
  if (!id) throw new Error("A name makes a payee");
  await space.update("payees", id, { name: "Corner Mkt" });
  const payees = new Map((await space.query("payees")).map((payee) => [payee.id, payee]));
  expect(payeeLabel({ payeeId: id, payee: "" }, payees)).toBe("Corner Mkt");
  // Its old name finds it again, since the ID came from that name
  expect(await space.transaction((tx) => ensurePayee(tx, "Corner Market"))).toBe(id);

  await space.delete("payees", id);
  const replacement = await space.transaction((tx) => ensurePayee(tx, "Corner Market"));
  expect(replacement).not.toBeNull();
  expect(replacement).not.toBe(id);
  await space.close();
});

test("a transaction from before payees reads its text", () => {
  expect(payeeLabel({ payee: "Corner Market" }, new Map())).toBe("Corner Market");
});

test("imports share one payee per bank name", async () => {
  const space = await openTestSpace();
  const balanceDate = 1_793_750_400;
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
          "balance-date": balanceDate,
          transactions: [
            { id: "1", posted: balanceDate + 60, amount: "-4.00", description: "COFFEE CO" },
            { id: "2", posted: balanceDate + 120, amount: "-5.00", description: "Coffee Co" },
          ],
        },
      ],
    }),
  );
  if (!parsed.ok) throw new Error("The fixture should parse");
  const bankAccount = parsed.value.accounts[0];
  if (!bankAccount) throw new Error("The fixture has an account");
  await openAccount(space, {
    name: "Checking",
    kind: "checking",
    startingBalanceMilli: bankAccount.balanceMilli,
    bank: { key: bankAccount.key, importAfterSec: balanceDate },
  });

  await importTransactions(space, parsed.value);

  const payeeIds = new Set(
    (await space.query("transactions")).map((transaction) => transaction.payeeId),
  );
  // One for the starting balance, one for the coffee shop
  expect(payeeIds.size).toBe(2);
  expect((await space.query("payees")).map((payee) => payee.name).toSorted()).toEqual([
    "COFFEE CO",
    "Starting balance",
  ]);
  await space.close();
});

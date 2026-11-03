import { httpRelay } from "@byearlybird/starling-client";
import { memoryStorage, openSpace } from "@byearlybird/starling-client/testing";
import { expect, test } from "vite-plus/test";
import { moveAssigned, openAccount, setAssigned } from "../src/actions";
import { assignmentID } from "../src/budget/assignment";
import type { CategoryID } from "../src/categories/category";
import { collections } from "../src/db";
import type { MonthKey } from "../src/month";
import { accountBalance } from "../src/transactions/transaction";

const NOVEMBER = "2026-11" as MonthKey;
const GROCERIES = "groceries" as CategoryID;
const EATING_OUT = "eating-out" as CategoryID;

/** A fresh space in memory that never syncs. */
const openTestSpace = () =>
  openSpace({
    storage: memoryStorage(),
    relay: httpRelay({ url: "http://localhost/relay/" }),
    collections,
  });

test("two devices assigning one category's month at once keep the later amount", async () => {
  const laptop = await openTestSpace();
  await setAssigned(laptop, NOVEMBER, GROCERIES, 200_000);

  // Meanwhile the phone, which also found no assignment, created one under the same ID, and
  // its change reached the server first. The laptop's pending write now applies after it.
  const id = assignmentID(NOVEMBER, GROCERIES);
  await laptop.receive({
    kind: "create",
    collection: "assignments",
    entityID: id,
    value: { id, month: NOVEMBER, categoryId: GROCERIES, amountMilli: 150_000 },
  });

  expect((await laptop.get("assignments", id))?.amountMilli).toBe(200_000);
  await laptop.close();
});

test("moves made on two devices at once both count", async () => {
  const GIFTS = "gifts" as CategoryID;
  const laptop = await openTestSpace();
  const id = (categoryId: CategoryID) => assignmentID(NOVEMBER, categoryId);
  // What both devices had already synced: $600 for groceries
  await laptop.receive(
    {
      kind: "create",
      collection: "assignments",
      entityID: id(GROCERIES),
      value: { id: id(GROCERIES), month: NOVEMBER, categoryId: GROCERIES },
    },
    {
      kind: "update",
      collection: "assignments",
      entityID: id(GROCERIES),
      value: { amountMilli: 600_000 },
    },
  );

  await moveAssigned(laptop, NOVEMBER, {
    fromId: GROCERIES,
    toId: EATING_OUT,
    amountMilli: 20_000,
  });
  // Meanwhile the phone moved $30 from groceries to gifts, and reached the server first
  await laptop.receive(
    {
      kind: "create",
      collection: "assignments",
      entityID: id(GIFTS),
      value: { id: id(GIFTS), month: NOVEMBER, categoryId: GIFTS },
    },
    {
      kind: "increment",
      collection: "assignments",
      entityID: id(GROCERIES),
      value: { amountMilli: -30_000 },
    },
    {
      kind: "increment",
      collection: "assignments",
      entityID: id(GIFTS),
      value: { amountMilli: 30_000 },
    },
  );

  const amountOf = async (categoryId: CategoryID) =>
    (await laptop.get("assignments", id(categoryId)))?.amountMilli;
  expect(await amountOf(GROCERIES)).toBe(550_000);
  expect(await amountOf(EATING_OUT)).toBe(20_000);
  expect(await amountOf(GIFTS)).toBe(30_000);
  await laptop.close();
});

test("covering overspending moves the money from one category's month to the other's", async () => {
  const space = await openTestSpace();
  await setAssigned(space, NOVEMBER, GROCERIES, 600_000);
  await setAssigned(space, NOVEMBER, EATING_OUT, 150_000);

  await moveAssigned(space, NOVEMBER, { fromId: GROCERIES, toId: EATING_OUT, amountMilli: 21_250 });

  const amountOf = async (categoryId: CategoryID) =>
    (await space.get("assignments", assignmentID(NOVEMBER, categoryId)))?.amountMilli;
  expect(await amountOf(GROCERIES)).toBe(578_750);
  expect(await amountOf(EATING_OUT)).toBe(171_250);
  await space.close();
});

test("an account opens with its starting balance, ready to assign", async () => {
  const space = await openTestSpace();
  const account = await openAccount(space, {
    name: "Checking",
    kind: "checking",
    startingBalanceMilli: 4_212_400,
  });

  const transactions = await space.query("transactions");
  expect(accountBalance(transactions, account.id)).toEqual({
    balanceMilli: 4_212_400,
    clearedMilli: 4_212_400,
  });
  expect(transactions[0]?.lines).toEqual([{ categoryId: null, amountMilli: 4_212_400 }]);
  await space.close();
});

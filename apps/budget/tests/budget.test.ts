import type { DayKey } from "@studio/utils";
import { describe, expect, test } from "vite-plus/test";
import type { AccountID } from "../src/accounts/account";
import { assignmentID } from "../src/budget/assignment";
import type { Assignment } from "../src/budget/assignment";
import { budgetMonth } from "../src/budget/budget";
import type { Category, CategoryID } from "../src/categories/category";
import { addMonth } from "../src/month";
import type { MonthKey } from "../src/month";
import { accountBalance } from "../src/transactions/transaction";
import type { Transaction, TransactionID } from "../src/transactions/transaction";

const CHECKING = "checking" as AccountID;
const SAVINGS = "savings" as AccountID;
const OCTOBER = "2026-10" as MonthKey;
const NOVEMBER = "2026-11" as MonthKey;
const DECEMBER = "2026-12" as MonthKey;

const category = (id: string, horizon: Category["horizon"] = "now"): Category => ({
  id: id as CategoryID,
  createdAt: "2026-01-01T00:00:00.000Z",
  name: id,
  horizon,
  hidden: false,
});

const groceries = category("groceries");
const vacation = category("vacation", "later");

const assign = (month: MonthKey, of: Category, amountMilli: number): Assignment => ({
  id: assignmentID(month, of.id),
  month,
  categoryId: of.id,
  amountMilli,
});

let transactionCount = 0;
const spend = (
  date: string,
  lines: readonly [Category | null, number][],
  accountId = CHECKING,
): Transaction => ({
  id: `t${transactionCount++}` as TransactionID,
  createdAt: "2026-01-01T00:00:00.000Z",
  accountId,
  date: date as DayKey,
  payee: "Somewhere",
  memo: "",
  cleared: false,
  lines: lines.map(([of, amountMilli]) => ({ categoryId: of?.id ?? null, amountMilli })),
});

const paycheck = (date: string, amountMilli: number) => spend(date, [[null, amountMilli]]);

function rowOf(budget: ReturnType<typeof budgetMonth>, of: Category) {
  const row = budget.categories.find((candidate) => candidate.category.id === of.id);
  if (!row) throw new Error(`No row for ${of.id}`);
  return row;
}

describe("budgetMonth", () => {
  test("money that arrives is ready to assign until it's given to a category", () => {
    const budget = budgetMonth(NOVEMBER, {
      categories: [groceries],
      assignments: [assign(NOVEMBER, groceries, 400_000)],
      transactions: [paycheck("2026-11-01", 1_000_000)],
    });
    expect(budget.readyToAssignMilli).toBe(600_000);
    expect(rowOf(budget, groceries)).toMatchObject({
      assignedMilli: 400_000,
      activityMilli: 0,
      availableMilli: 400_000,
    });
  });

  test("what's left in a category carries into the next month", () => {
    const data = {
      categories: [groceries],
      assignments: [assign(OCTOBER, groceries, 400_000), assign(NOVEMBER, groceries, 100_000)],
      transactions: [
        paycheck("2026-10-01", 1_000_000),
        spend("2026-10-12", [[groceries, -350_000]]),
      ],
    };
    expect(rowOf(budgetMonth(NOVEMBER, data), groceries)).toMatchObject({
      assignedMilli: 100_000,
      activityMilli: 0,
      availableMilli: 150_000,
    });
  });

  test("overspending resets to zero next month and comes out of Ready to assign", () => {
    const data = {
      categories: [groceries],
      assignments: [assign(OCTOBER, groceries, 100_000)],
      transactions: [paycheck("2026-10-01", 500_000), spend("2026-10-12", [[groceries, -130_000]])],
    };
    const october = budgetMonth(OCTOBER, data);
    expect(rowOf(october, groceries).availableMilli).toBe(-30_000);
    expect(october.readyToAssignMilli).toBe(400_000);

    const november = budgetMonth(NOVEMBER, data);
    expect(rowOf(november, groceries).availableMilli).toBe(0);
    expect(november.readyToAssignMilli).toBe(370_000);
  });

  test("money assigned to a later month isn't ready to assign now", () => {
    const budget = budgetMonth(NOVEMBER, {
      categories: [vacation],
      assignments: [assign(DECEMBER, vacation, 200_000)],
      transactions: [paycheck("2026-11-01", 500_000)],
    });
    expect(budget.readyToAssignMilli).toBe(300_000);
    expect(rowOf(budget, vacation).availableMilli).toBe(0);
  });

  test("money that arrives in a later month isn't ready to assign yet", () => {
    const budget = budgetMonth(NOVEMBER, {
      categories: [],
      assignments: [],
      transactions: [paycheck("2026-11-30", 100_000), paycheck("2026-12-01", 500_000)],
    });
    expect(budget.readyToAssignMilli).toBe(100_000);
  });

  test("a split purchase spends from each of its categories", () => {
    const budget = budgetMonth(NOVEMBER, {
      categories: [groceries, vacation],
      assignments: [],
      transactions: [
        spend("2026-11-03", [
          [groceries, -40_000],
          [vacation, -25_000],
        ]),
      ],
    });
    expect(rowOf(budget, groceries).activityMilli).toBe(-40_000);
    expect(rowOf(budget, vacation).activityMilli).toBe(-25_000);
  });

  test("a line naming a category this device doesn't know counts toward Ready to assign", () => {
    const unknown = category("from-a-newer-device");
    const budget = budgetMonth(NOVEMBER, {
      categories: [groceries],
      assignments: [assign(NOVEMBER, unknown, 50_000)],
      transactions: [paycheck("2026-11-01", 100_000), spend("2026-11-02", [[unknown, -20_000]])],
    });
    expect(budget.readyToAssignMilli).toBe(80_000);
  });

  test("a month with no data shows every category at zero", () => {
    const budget = budgetMonth(NOVEMBER, {
      categories: [groceries],
      assignments: [],
      transactions: [],
    });
    expect(budget.readyToAssignMilli).toBe(0);
    expect(rowOf(budget, groceries)).toMatchObject({ assignedMilli: 0, availableMilli: 0 });
  });
});

/**
 * A small seeded generator (mulberry32), so a failing history can be replayed
 * from its seed without a property-testing library.
 */
function randomFrom(seed: number) {
  let state = seed;
  const next = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    int: (min: number, max: number) => min + Math.floor(next() * (max - min + 1)),
    pick: <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)]!,
  };
}

test("every month, available money plus Ready to assign is what the accounts hold", () => {
  const categories = [groceries, vacation, category("rent"), category("gifts", "later")];
  const months = Array.from({ length: 6 }, (_, index) => addMonth("2026-06" as MonthKey, index));

  for (let seed = 1; seed <= 200; seed++) {
    const random = randomFrom(seed);
    const transactions: Transaction[] = [];
    const assignments = new Map<string, Assignment>();
    for (const month of months) {
      for (let count = random.int(0, 8); count > 0; count--) {
        const date = `${month}-${String(random.int(1, 28)).padStart(2, "0")}`;
        const lines: [Category | null, number][] = [];
        for (let line = random.int(1, 3); line > 0; line--) {
          const of = random.pick([null, ...categories]);
          lines.push([of, of === null ? random.int(-50, 300) * 1000 : random.int(-200, 20) * 1000]);
        }
        transactions.push(spend(date, lines, random.pick([CHECKING, SAVINGS])));
      }
      for (const of of categories) {
        if (random.int(0, 2) === 0) continue;
        const assignment = assign(month, of, random.int(-20, 200) * 1000);
        assignments.set(assignment.id, assignment);
      }
    }

    // Only data up to each month: the identity holds for the latest month with data
    for (const month of months) {
      const data = {
        categories,
        assignments: [...assignments.values()].filter((assignment) => assignment.month <= month),
        transactions: transactions.filter((transaction) => transaction.date.slice(0, 7) <= month),
      };
      const budget = budgetMonth(month, data);
      let budgeted = budget.readyToAssignMilli;
      for (const row of budget.categories) budgeted += row.availableMilli;
      const held =
        accountBalance(data.transactions, CHECKING).balanceMilli +
        accountBalance(data.transactions, SAVINGS).balanceMilli;
      expect(budgeted, `seed ${seed}, ${month}`).toBe(held);
    }
  }
});

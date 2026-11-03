import { expect, test } from "vite-plus/test";
import { shareLeft, spendingLabel, spendingOf } from "../src/budget/spending";

const row = (activityMilli: number, availableMilli: number) => ({ activityMilli, availableMilli });

test("spending counts carried money as well as assigned", () => {
  // $100 carried over and $50 assigned, then $30 spent
  const spending = spendingOf(row(-30_000, 120_000));
  expect(spending).toEqual({ kind: "spending", spentMilli: 30_000, ofMilli: 150_000 });
  expect(shareLeft(spending)).toBeCloseTo(0.8);
  expect(spendingLabel(spending)).toBe("Spent $30.00 of $150.00");
});

test("each standing reads as it should", () => {
  expect(spendingOf(row(0, 0))).toEqual({ kind: "empty" });
  expect(spendingOf(row(0, 100_000))).toEqual({ kind: "unspent" });
  expect(spendingLabel(spendingOf(row(-57_250, 0)))).toBe("All spent");
  expect(spendingLabel(spendingOf(row(-134_920, -34_920)))).toBe("Overspent by $34.92");
  // Refunds outweighing spending are nothing spent
  expect(spendingOf(row(8_870, 108_870))).toEqual({ kind: "unspent" });
});

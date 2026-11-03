import { expect, test } from "vite-plus/test";
import { formatMoney, parseMoney } from "../src/money";

test.each([
  ["42.18", 42_180],
  ["$1,234.5", 1_234_500],
  ["-3", -3_000],
  ["−21.25", -21_250],
  [".29", 290],
  ["0.29", 290],
  ["7.", 7_000],
  [" 15 ", 15_000],
  ["-0", 0],
])("parses %j as %i milliunits", (text, amountMilli) => {
  expect(parseMoney(text, "amount")).toEqual({ ok: true, value: amountMilli });
});

test.each(["", "-", ".", "12.345", "1.2.3", "abc", "--4", "4-"])("refuses %j", (text) => {
  expect(parseMoney(text, "amount").ok).toBe(false);
});

test("formats milliunits as dollars, with a minus sign for money out", () => {
  expect(formatMoney(1_971_720)).toBe("$1,971.72");
  expect(formatMoney(-21_250)).toBe("−$21.25");
  expect(formatMoney(0)).toBe("$0.00");
});

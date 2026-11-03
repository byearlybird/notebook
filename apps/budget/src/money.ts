import { Err, Ok } from "@studio/utils";
import type { ParseError, Result } from "@studio/utils";

/*
 * Amounts are integer milliunits: 1000 is one dollar, as YNAB's API counts
 * them. Integers keep sums exact, where floats would drift a cent at a time,
 * and stay plain JSON numbers in a record. Every amount field ends in `Milli`.
 */

const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

/** An amount as dollars and cents, with a minus sign rather than parentheses: `−$21.25`. */
export function formatMoney(amountMilli: number): string {
  const text = dollars.format(Math.abs(amountMilli) / 1000);
  return amountMilli < 0 ? `−${text}` : text;
}

/** An amount as a person types it into a field, with no currency sign: `21.25`. */
export function formatMoneyInput(amountMilli: number): string {
  return (amountMilli / 1000).toFixed(2);
}

/**
 * An amount a person typed, such as `42.18`, `$1,234.5` or `-3`, in
 * milliunits. Cents are read from the text, never through a float, so
 * `0.29` is exactly 290.
 */
export function parseMoney(text: string, label: string): Result<number, ParseError> {
  const cleaned = text
    .trim()
    .replace(/[$,\s]/g, "")
    .replace("−", "-");
  const match = /^(-?)(\d*)(?:\.(\d{0,2}))?$/.exec(cleaned);
  if (!match) return Err({ kind: "invalid", label });
  const [, sign, whole = "", cents = ""] = match;
  if (whole === "" && cents === "") return Err({ kind: "invalid", label });
  const amountMilli = Number(whole || "0") * 1000 + Number(cents.padEnd(2, "0")) * 10;
  if (!Number.isSafeInteger(amountMilli)) return Err({ kind: "invalid", label });
  // `-0` would store as 0 anyway, but a negative zero reads oddly in tests
  return Ok(sign === "-" && amountMilli !== 0 ? -amountMilli : amountMilli);
}

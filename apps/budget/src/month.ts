import { Err, formatMonthYear, localDayKey, Ok } from "@studio/utils";
import type { Branded, DayKey, ParseError, Result } from "@studio/utils";

/** A calendar month as `YYYY-MM`, which sorts as text in time order. A budget is kept month by month. */
export type MonthKey = Branded<string, "MonthKey">;

/** The month a day falls in. */
export const monthOf = (day: DayKey): MonthKey => day.slice(0, 7) as MonthKey;

/** The month it is now, on this device's calendar. */
export const currentMonth = (now: Date = new Date()): MonthKey => monthOf(localDayKey(now));

/** The month `count` months after `month`, or before it for a negative count. */
export function addMonth(month: MonthKey, count: number): MonthKey {
  const [year = 0, monthNumber = 1] = month.split("-").map(Number);
  const date = new Date(year, monthNumber - 1 + count, 1);
  return monthOf(localDayKey(date));
}

/** A month from outside, such as a link's search params. */
export function parseMonthKey(value: unknown): Result<MonthKey, ParseError> {
  return typeof value === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(value)
    ? Ok(value as MonthKey)
    : Err({ kind: "invalid", label: "month" });
}

/** `November 2026`. */
export function formatMonth(month: MonthKey): string {
  const [year = 0, monthNumber = 1] = month.split("-").map(Number);
  return formatMonthYear(new Date(year, monthNumber - 1, 1));
}

/** `November`. */
export function formatMonthName(month: MonthKey): string {
  const [year = 0, monthNumber = 1] = month.split("-").map(Number);
  return new Date(year, monthNumber - 1, 1).toLocaleDateString(undefined, { month: "long" });
}

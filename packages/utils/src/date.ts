import type { ParseError } from "./parse";
import { Err, Ok } from "./result";
import type { Result } from "./result";

/**
 * A local calendar day as `YYYY-MM-DD`. Narrower than `string` so that a day sliced off
 * `toISOString()`, which is the UTC day, doesn't compile.
 */
export type DayKey = `${number}-${string}-${string}`;

export function localDayKey(date: Date): DayKey {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function parseDayKey(value: unknown, label: string): Result<DayKey, ParseError> {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? Ok(value as DayKey)
    : Err({ kind: "invalid", label });
}

export type DaySpan = { readonly first: DayKey; readonly last: DayKey };

/** `dates` must be in order. */
export function daySpan(dates: readonly Date[]): DaySpan | undefined {
  const first = dates[0];
  const last = dates.at(-1);
  return first && last ? { first: localDayKey(first), last: localDayKey(last) } : undefined;
}

/** Avoids the UTC shift of parsing the key as a date. */
export function localDayFromKey(key: DayKey): Date {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(year ?? 0, (month ?? 1) - 1, day ?? 1);
}

export function isSameDay(a: Date, b: Date): boolean {
  return localDayKey(a) === localDayKey(b);
}

export function formatRelativeDay(date: Date, now: Date = new Date()): string | null {
  if (isSameDay(date, now)) return "Today";
  if (isSameDay(date, addDays(now, -1))) return "Yesterday";
  if (isSameDay(date, addDays(now, 1))) return "Tomorrow";
  return null;
}

export function startOfWeek(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - daysSinceMonday(date));
}

function daysSinceMonday(date: Date): number {
  return (date.getDay() + 6) % 7;
}

export function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function startOfMonth(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

export function addMonths(date: Date, amount: number): Date {
  return new Date(date.getFullYear(), date.getMonth() + amount, 1);
}

export function monthGrid(date: Date): Date[][] {
  const month = startOfMonth(date);
  const daysInMonth = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const leadingDays = daysSinceMonday(month);
  const cells = Array.from(
    { length: leadingDays },
    (_, index) => new Date(month.getFullYear(), month.getMonth(), index - leadingDays + 1),
  );

  for (let day = 1; day <= daysInMonth; day += 1) {
    cells.push(new Date(month.getFullYear(), month.getMonth(), day));
  }

  while (cells.length % 7 !== 0) {
    cells.push(new Date(month.getFullYear(), month.getMonth(), cells.length - leadingDays + 1));
  }

  return Array.from({ length: cells.length / 7 }, (_, week) => cells.slice(week * 7, week * 7 + 7));
}

// `toLocaleDateString` builds a formatter on every call, which costs more than
// the formatting itself, and a view formats dozens of dates per render.
const formatters = new Map<string, Intl.DateTimeFormat>();

function formatDate(date: Date, options: Intl.DateTimeFormatOptions): string {
  const key = JSON.stringify(options);
  let formatter = formatters.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(undefined, options);
    formatters.set(key, formatter);
  }
  return formatter.format(date);
}

/** `Aug 24` in the same year as the reference point, `Aug 24, 2025` otherwise. */
export function formatCalendarDate(
  date: Date,
  {
    month = "short",
    weekday = false,
    now = new Date(),
  }: { month?: "short" | "long"; weekday?: boolean; now?: Date } = {},
): string {
  const options: Intl.DateTimeFormatOptions = { month, day: "numeric" };
  if (weekday) options.weekday = "long";
  if (date.getFullYear() !== now.getFullYear()) options.year = "numeric";
  return formatDate(date, options);
}

export function formatFullDate(
  date: Date,
  { weekday = false }: { weekday?: boolean } = {},
): string {
  return formatDate(date, { dateStyle: weekday ? "full" : "long" });
}

export function formatMonthYear(date: Date): string {
  return formatDate(date, { month: "long", year: "numeric" });
}

export function formatWeekday(date: Date): string {
  return formatDate(date, { weekday: "long" });
}

/**
 * `Sep 7 - 13` within one month, `Aug 30 - Sep 5` across two. A year the reader cannot infer rides
 * on the end date.
 */
export function formatDateRange(
  start: Date,
  end: Date,
  { month = "short", now = new Date() }: { month?: "short" | "long"; now?: Date } = {},
): string {
  const sameMonth =
    start.getFullYear() === end.getFullYear() && start.getMonth() === end.getMonth();
  if (!sameMonth) {
    return `${formatCalendarDate(start, { month, now })} - ${formatCalendarDate(end, { month, now })}`;
  }

  const from = formatDate(start, { month, day: "numeric" });
  const to =
    end.getFullYear() === now.getFullYear()
      ? String(end.getDate())
      : `${end.getDate()}, ${end.getFullYear()}`;
  return `${from} - ${to}`;
}

export function addDays(date: Date, amount: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + amount);
}

export function dateRange(start: Date, count: number): Date[] {
  return Array.from({ length: count }, (_, day) => addDays(start, day));
}

/** Stable key for grouping dates by the reader's local calendar day. */
export function localDayKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** Rebuilds a local midnight from a `localDayKey`, without a UTC parse shift. */
export function localDayFromKey(key: string): Date {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(year ?? 0, (month ?? 1) - 1, day ?? 1);
}

/** Whether two dates land on the same local calendar day. */
export function isSameDay(a: Date, b: Date): boolean {
  return localDayKey(a) === localDayKey(b);
}

/** "Today", "Yesterday" or "Tomorrow" for a date within a day of `now`, else null. */
export function formatRelativeDay(date: Date, now: Date = new Date()): string | null {
  if (isSameDay(date, now)) return "Today";
  if (isSameDay(date, addDays(now, -1))) return "Yesterday";
  if (isSameDay(date, addDays(now, 1))) return "Tomorrow";
  return null;
}

/** The Monday that begins `date`'s local-calendar week. */
export function startOfWeek(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - daysSinceMonday(date));
}

/** 0 for Monday through 6 for Sunday; `getDay` counts from Sunday. */
function daysSinceMonday(date: Date): number {
  return (date.getDay() + 6) % 7;
}

/** The first local-calendar day of the month containing `date`. */
export function startOfMonth(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

/** The first local-calendar day of the month `amount` months from `date`. */
export function addMonths(date: Date, amount: number): Date {
  return new Date(date.getFullYear(), date.getMonth() + amount, 1);
}

/** A Monday-first month grid, including adjacent-month dates in its boundary weeks. */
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

/**
 * Formats a calendar date against a reference point, dropping the year the
 * reader can infer: `Aug 24` within the same year, `Aug 24, 2025` for anything
 * older. `month` picks the width -- `"long"` gives `August 24` -- and `weekday`
 * leads with the day's name: `Monday, August 24`.
 *
 * Relative in the calendar sense, not the elapsed sense -- it never says
 * "2 hours ago".
 */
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
  return date.toLocaleDateString(undefined, options);
}

/**
 * A date with its year always stated, for where the reader has no "now" to
 * infer it from: `August 24, 2026`, or with `weekday`, `Monday, August 24, 2026`.
 */
export function formatFullDate(
  date: Date,
  { weekday = false }: { weekday?: boolean } = {},
): string {
  return date.toLocaleDateString(undefined, { dateStyle: weekday ? "full" : "long" });
}

/** The month and year alone, as a calendar titles a page: `August 2026`. */
export function formatMonthYear(date: Date): string {
  return date.toLocaleDateString(undefined, { month: "long", year: "numeric" });
}

/** The day's name: `Monday`. */
export function formatWeekday(date: Date): string {
  return date.toLocaleDateString(undefined, { weekday: "long" });
}

/**
 * The span between two calendar dates, dropping what the reader can infer from
 * the other end: `Sep 7 - 13` within one month, `Aug 30 - Sep 5` across two.
 * A year the reader cannot infer rides on the end date, covering the whole
 * span rather than repeating.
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

  const from = start.toLocaleDateString(undefined, { month, day: "numeric" });
  const to =
    end.getFullYear() === now.getFullYear()
      ? String(end.getDate())
      : `${end.getDate()}, ${end.getFullYear()}`;
  return `${from} - ${to}`;
}

/** The local-calendar day `amount` days from `date`. */
export function addDays(date: Date, amount: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + amount);
}

/** `count` consecutive local-calendar days beginning at `start`. */
export function dateRange(start: Date, count: number): Date[] {
  return Array.from({ length: count }, (_, day) => addDays(start, day));
}

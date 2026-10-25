import { expect, test } from "vite-plus/test";
import {
  addDays,
  addMonths,
  dateRange,
  formatCalendarDate,
  formatDateRange,
  localDayFromKey,
  localDayKey,
  monthGrid,
  parseDayKey,
  startOfWeek,
} from "../src/date";
import { orThrow } from "../src/parse";

test("monthGrid starts on Monday and fills boundary weeks with adjacent-month dates", () => {
  const grid = monthGrid(new Date(2026, 7, 15));

  expect(grid.length).toBe(6);
  expect(grid[0]?.map(localDayKey)).toEqual([
    "2026-07-27",
    "2026-07-28",
    "2026-07-29",
    "2026-07-30",
    "2026-07-31",
    "2026-08-01",
    "2026-08-02",
  ]);
  expect(grid.at(-1)?.map(localDayKey)).toEqual([
    "2026-08-31",
    "2026-09-01",
    "2026-09-02",
    "2026-09-03",
    "2026-09-04",
    "2026-09-05",
    "2026-09-06",
  ]);
});

test("addMonths crosses year boundaries and normalizes to the first", () => {
  expect(localDayKey(addMonths(new Date(2026, 11, 31), 1))).toBe("2027-01-01");
  expect(localDayKey(addMonths(new Date(2026, 0, 31), -1))).toBe("2025-12-01");
});

test("startOfWeek uses a Monday-to-Sunday local week", () => {
  expect(localDayKey(startOfWeek(new Date(2026, 7, 30)))).toBe("2026-08-24");
  expect(localDayKey(startOfWeek(new Date(2026, 7, 31)))).toBe("2026-08-31");
  expect(localDayKey(startOfWeek(new Date(2026, 8, 6)))).toBe("2026-08-31");
});

test("local day keys round trip without a timezone shift", () => {
  const key = orThrow(parseDayKey("2026-08-31", "day"), "Day");
  expect(localDayKey(localDayFromKey(key))).toBe("2026-08-31");
});

test("parseDayKey refuses anything but a zero-padded YYYY-MM-DD", () => {
  expect(parseDayKey("2026-8-31", "day").ok).toBe(false);
  expect(parseDayKey("2026-08-31T00:00", "day").ok).toBe(false);
  expect(parseDayKey(20260831, "day").ok).toBe(false);
});

test("addDays crosses month and year boundaries in both directions", () => {
  expect(localDayKey(addDays(new Date(2026, 7, 31), 1))).toBe("2026-09-01");
  expect(localDayKey(addDays(new Date(2026, 0, 1), -1))).toBe("2025-12-31");
  expect(localDayKey(addDays(new Date(2028, 1, 28), 1))).toBe("2028-02-29");
});

test("addDays lands on the calendar day across a DST transition", () => {
  // US spring-forward: the 24-hour arithmetic a timestamp offset would use
  // lands at 23:00 the day before.
  expect(localDayKey(addDays(new Date(2026, 2, 7), 1))).toBe("2026-03-08");
  expect(localDayKey(addDays(new Date(2026, 9, 31), 1))).toBe("2026-11-01");
});

test("dateRange returns consecutive days from its start", () => {
  expect(dateRange(new Date(2026, 7, 30), 4).map(localDayKey)).toEqual([
    "2026-08-30",
    "2026-08-31",
    "2026-09-01",
    "2026-09-02",
  ]);
});

test("formatDateRange keeps the month on both ends only when the span crosses one", () => {
  const now = new Date(2026, 7, 31);

  expect(formatDateRange(new Date(2026, 8, 6), new Date(2026, 8, 12), { now })).toBe("Sep 6 - 12");
  expect(formatDateRange(new Date(2026, 7, 30), new Date(2026, 8, 5), { now })).toBe(
    "Aug 30 - Sep 5",
  );
});

test("formatDateRange states a year the reader cannot infer, once", () => {
  const now = new Date(2026, 7, 31);

  expect(formatDateRange(new Date(2025, 8, 7), new Date(2025, 8, 13), { now })).toBe(
    "Sep 7 - 13, 2025",
  );
  expect(formatDateRange(new Date(2025, 11, 28), new Date(2026, 0, 3), { now })).toBe(
    "Dec 28, 2025 - Jan 3",
  );
});

test("formatCalendarDate leads with the weekday and still drops an inferable year", () => {
  const now = new Date(2026, 9, 15);

  expect(formatCalendarDate(new Date(2026, 9, 12), { month: "long", weekday: true, now })).toBe(
    "Monday, October 12",
  );
  expect(formatCalendarDate(new Date(2025, 9, 13), { month: "long", weekday: true, now })).toBe(
    "Monday, October 13, 2025",
  );
});

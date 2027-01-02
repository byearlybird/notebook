import { expect, test } from "bun:test";
import {
  addDays,
  addMonths,
  DayKeySchema,
  formatDateRange,
  localDayFromKey,
  localDayKey,
  monthGrid,
  startOfWeek,
} from "../src/utils/date";

// Bun runs tests in UTC, where a local day and a UTC day never differ.
function inNewYork(run: () => void): void {
  const realTimeZone = process.env.TZ;
  process.env.TZ = "America/New_York";
  try {
    run();
  } finally {
    process.env.TZ = realTimeZone ?? "UTC";
  }
}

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

test("a day key reads as that local day, west of UTC too", () => {
  inNewYork(() => {
    const day = localDayFromKey("2026-08-31");
    expect([day.getFullYear(), day.getMonth(), day.getDate(), day.getHours()]).toEqual([
      2026, 7, 31, 0,
    ]);
    expect(localDayKey(day)).toBe("2026-08-31");
  });
});

test("DayKeySchema refuses anything but a zero-padded YYYY-MM-DD", () => {
  expect(DayKeySchema.safeParse("2026-8-31").success).toBe(false);
  expect(DayKeySchema.safeParse("2026-08-31T00:00").success).toBe(false);
  expect(DayKeySchema.safeParse(20260831).success).toBe(false);
});

test("addDays crosses month and year boundaries in both directions", () => {
  expect(localDayKey(addDays(new Date(2026, 7, 31), 1))).toBe("2026-09-01");
  expect(localDayKey(addDays(new Date(2026, 0, 1), -1))).toBe("2025-12-31");
  expect(localDayKey(addDays(new Date(2028, 1, 28), 1))).toBe("2028-02-29");
});

test("addDays lands on the calendar day across a DST transition", () => {
  inNewYork(() => {
    // November 1st has 25 hours, so adding 24 of them would stay on it.
    expect(localDayKey(addDays(new Date(2026, 10, 1), 1))).toBe("2026-11-02");
  });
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

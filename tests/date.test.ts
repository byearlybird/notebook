import { expect, test } from "bun:test";
import { addDays, localDayFromKey, localDayKey, monthGrid, startOfWeek } from "../src/utils/date";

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

test("addDays lands on the calendar day across a DST transition", () => {
  inNewYork(() => {
    // November 1st has 25 hours, so adding 24 of them would stay on it.
    expect(localDayKey(addDays(new Date(2026, 10, 1), 1))).toBe("2026-11-02");
  });
});

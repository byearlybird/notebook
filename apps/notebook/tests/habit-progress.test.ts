import { expect, test } from "vite-plus/test";
import { addDays, localDayFromKey, localDayKey } from "@studio/utils";
import type { DayKey } from "@studio/utils";
import { habitProgress, isBuilt } from "../src/habits/habit-progress";
import { newHabitID } from "../src/habits/habit-schema";
import type { Habit } from "../src/habits/habit-schema";
import { dayKey } from "./testing";

function habit(createdOn: DayKey, changes: Partial<Habit> = {}): Habit {
  return {
    id: newHabitID(),
    name: "Read",
    icon: "book",
    createdAt: `${createdOn}T12:00:00.000Z`,
    createdOn,
    archived: false,
    ...changes,
  };
}

/** The days from first that keep(dayIndex) picks, as done days. */
function doneDays(first: DayKey, count: number, keep: (dayIndex: number) => boolean): Set<DayKey> {
  const start = localDayFromKey(first);
  const days = new Set<DayKey>();
  for (let index = 0; index < count; index++) {
    if (keep(index)) days.add(localDayKey(addDays(start, index)));
  }
  return days;
}

// 2026-11-02 is a Monday.
const MONDAY = dayKey("2026-11-02");

test("counts days from the day the habit became active, including today", () => {
  const progress = habitProgress(habit(MONDAY), new Set(), localDayFromKey(dayKey("2026-11-11")));
  expect(progress.daysActive).toBe(10);
});

test("splits days into Monday weeks, the first and last cut to the days active", () => {
  const started = dayKey("2026-11-05"); // Thursday
  const done = new Set([started, dayKey("2026-11-10")]);
  const progress = habitProgress(habit(started), done, localDayFromKey(dayKey("2026-11-11")));

  expect(progress.weeks.map(({ dueDays, doneDays }) => ({ dueDays, doneDays }))).toEqual([
    { dueDays: 4, doneDays: 1 },
    { dueDays: 3, doneDays: 1 },
  ]);
});

test("ignores days done before the habit last became active", () => {
  const progress = habitProgress(
    habit(MONDAY),
    new Set([dayKey("2026-10-30")]),
    localDayFromKey(MONDAY),
  );
  expect(progress.weeks).toEqual([{ start: localDayFromKey(MONDAY), dueDays: 1, doneDays: 0 }]);
});

test("is too early for a trend before eight full weeks", () => {
  const today = addDays(localDayFromKey(MONDAY), 7 * 8 - 2); // a Saturday, so seven full weeks
  const progress = habitProgress(habit(MONDAY), new Set(), today);
  expect(progress.trend).toEqual({ kind: "early" });
});

test("reads the last four full weeks against the four before them", () => {
  const today = addDays(localDayFromKey(MONDAY), 7 * 8 + 2); // Wednesday of week nine
  const trendOf = (keep: (dayIndex: number) => boolean) =>
    habitProgress(habit(MONDAY), doneDays(MONDAY, 7 * 9, keep), today).trend.kind;

  // 3 a week, then 5 a week
  expect(trendOf((i) => i % 7 < (i < 28 ? 3 : 5))).toBe("up");
  expect(trendOf((i) => i % 7 < (i < 28 ? 5 : 3))).toBe("down");
  // 4 a week, then a day less across all four weeks: under the threshold
  expect(trendOf((i) => i % 7 < 4 && i !== 30)).toBe("steady");
});

test("days a week lately leaves out the week still going", () => {
  const today = addDays(localDayFromKey(MONDAY), 7 * 4 + 1);
  // Every other day for four weeks, then every day of the fifth so far
  const progress = habitProgress(
    habit(MONDAY),
    doneDays(MONDAY, 7 * 5, (i) => i >= 28 || i % 2 === 0),
    today,
  );
  expect(progress.recentDaysPerWeek).toBeCloseTo(3.5);
});

test("a week isn't full on its Sunday, while today may yet be done", () => {
  // Four weeks done every day, then a fifth done every day but its Sunday, which is today
  const sunday = addDays(localDayFromKey(MONDAY), 7 * 5 - 1);
  const progress = habitProgress(
    habit(MONDAY),
    doneDays(MONDAY, 7 * 5 - 1, () => true),
    sunday,
  );
  expect(progress.recentDaysPerWeek).toBe(7);
});

test("weekday shares are left out for weekdays not reached yet", () => {
  const progress = habitProgress(habit(MONDAY), new Set([MONDAY]), localDayFromKey(MONDAY));
  expect(progress.weekdayShares).toEqual([
    1,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
  ]);
});

test("a habit is built only when archived as built since it last became active", () => {
  const builtOn = dayKey("2026-12-01");
  expect(isBuilt(habit(MONDAY, { archived: true, archivedAs: "built", builtOn }))).toBe(true);
  expect(isBuilt(habit(MONDAY, { archived: true, archivedAs: "dropped" }))).toBe(false);
  // Restored after being built, then archived again: dropped this time.
  expect(isBuilt(habit(MONDAY, { archived: true, archivedAs: "dropped", builtOn }))).toBe(false);
  // Restored on a later day, then archived by a version from before archivedAs, which leaves it
  const before = dayKey("2026-10-01");
  expect(isBuilt(habit(MONDAY, { archived: true, archivedAs: "built", builtOn: before }))).toBe(
    false,
  );
  // Restored after being built, and still active
  expect(isBuilt(habit(MONDAY, { archivedAs: "built", builtOn }))).toBe(false);
});

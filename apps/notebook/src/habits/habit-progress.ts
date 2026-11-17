import { dateRange, localDayFromKey, localDayKey, startOfWeek } from "@studio/utils";
import type { DayKey } from "@studio/utils";
import type { Habit } from "./habit-schema";

/**
 * About how long a daily habit takes to feel automatic: the median in Lally et
 * al. (2009), "How are habits formed", where it ranged from 18 to 254 days.
 * Missing the odd day didn't set people back there, so progress counts days
 * since the habit began, not a streak.
 */
export const SETTLE_DAYS = 66;

/** Weeks compared on each side of a trend. */
const TREND_WEEKS = 4;
/** How far the share of days done must move between them to read as a change. */
const TREND_SHARE = 0.08;

/** A week from its Monday: its days the habit was active so far, and how many were done. */
export type HabitWeekCount = { start: Date; dueDays: number; doneDays: number };

/**
 * The last TREND_WEEKS full weeks against the TREND_WEEKS before them; early
 * until there are that many of each. A full week has seven active days and is over.
 */
export type HabitTrend = { kind: "early" } | { kind: "up" } | { kind: "steady" } | { kind: "down" };

export type HabitProgress = {
  /** Days since the habit last became active (`createdOn`), counting that day and today. */
  daysActive: number;
  /** From the week it became active to this one, oldest first. */
  weeks: HabitWeekCount[];
  trend: HabitTrend;
  /** Days a week it was done over the last TREND_WEEKS full weeks; undefined before a full week. */
  recentDaysPerWeek: number | undefined;
  /** Monday first: the share of each weekday's active days that were done; undefined for one not reached yet. */
  weekdayShares: (number | undefined)[];
};

/**
 * How a habit has gone since it last became active, read from the days it was
 * done (doneOn). Days before `createdOn` don't count, so time spent archived is
 * never missed.
 */
export function habitProgress(
  habit: Habit,
  doneOn: ReadonlySet<DayKey>,
  today: Date,
): HabitProgress {
  const start = localDayFromKey(habit.createdOn);
  // Rounded, as a day across a daylight-saving change isn't 24 hours.
  const daysActive = Math.max(0, Math.round((today.getTime() - start.getTime()) / 86_400_000) + 1);

  const weeks: HabitWeekCount[] = [];
  // Monday first
  const dueByWeekday = Array.from({ length: 7 }, () => 0);
  const doneByWeekday = Array.from({ length: 7 }, () => 0);
  for (const date of dateRange(start, daysActive)) {
    const weekStart = startOfWeek(date);
    let week = weeks.at(-1);
    if (!week || week.start.getTime() !== weekStart.getTime()) {
      week = { start: weekStart, dueDays: 0, doneDays: 0 };
      weeks.push(week);
    }
    const done = doneOn.has(localDayKey(date)) ? 1 : 0;
    const weekday = (date.getDay() + 6) % 7;
    week.dueDays += 1;
    week.doneDays += done;
    dueByWeekday[weekday] = (dueByWeekday[weekday] ?? 0) + 1;
    doneByWeekday[weekday] = (doneByWeekday[weekday] ?? 0) + done;
  }

  // The last week holds today, which may yet be done, so it isn't full even on its Sunday.
  const fullWeeks = weeks.slice(0, -1).filter((week) => week.dueDays === 7);
  const recent = shareDone(fullWeeks.slice(-TREND_WEEKS));
  return {
    daysActive,
    weeks,
    trend: trend(fullWeeks),
    recentDaysPerWeek: recent === undefined ? undefined : recent * 7,
    weekdayShares: dueByWeekday.map((due, weekday) =>
      due === 0 ? undefined : (doneByWeekday[weekday] ?? 0) / due,
    ),
  };
}

function trend(fullWeeks: HabitWeekCount[]): HabitTrend {
  if (fullWeeks.length < TREND_WEEKS * 2) return { kind: "early" };
  const recent = shareDone(fullWeeks.slice(-TREND_WEEKS));
  const before = shareDone(fullWeeks.slice(-TREND_WEEKS * 2, -TREND_WEEKS));
  if (recent === undefined || before === undefined) return { kind: "early" };
  const change = recent - before;
  if (change >= TREND_SHARE) return { kind: "up" };
  if (change <= -TREND_SHARE) return { kind: "down" };
  return { kind: "steady" };
}

function shareDone(weeks: HabitWeekCount[]): number | undefined {
  let due = 0;
  let done = 0;
  for (const week of weeks) {
    due += week.dueDays;
    done += week.doneDays;
  }
  return due === 0 ? undefined : done / due;
}

/** Archived as built, rather than dropped. */
export function isBuilt(habit: Habit): boolean {
  // ISO calendar dates have the same lexical and chronological order. The date check still
  // catches a habit restored later and archived by a version that doesn't write archivedAs.
  return (
    habit.archived &&
    habit.archivedAs === "built" &&
    habit.builtOn !== undefined &&
    habit.builtOn >= habit.createdOn
  );
}

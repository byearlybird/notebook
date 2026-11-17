import { dateRange, localDayKey } from "@studio/utils";
import type { DayKey } from "@studio/utils";
import { compareHabits } from "./habit-queries";
import type { DayHabit } from "./habit-queries";
import type { Habit, HabitID } from "./habit-schema";

/**
 * A habit on one day: done, missed, or nothing to mark, because the habit
 * wasn't active that day (before it began, or while archived) and wasn't done,
 * or the day hasn't come yet.
 */
type LaneDay = { date: Date; dayKey: DayKey; state: "done" | "missed" | "none" };

/**
 * One habit across one week, with how many of its days so far were done.
 * active: the habit was active on some day of the week, so its days can be
 * missed; otherwise the lane shows only the days it was done.
 */
export type HabitLane = {
  habit: Habit;
  days: LaneDay[];
  doneCount: number;
  dueCount: number;
  active: boolean;
};

/** "4/7", or for a week the habit wasn't active in, which shows only the days it was done, "4". */
export function laneCount({ active, doneCount, dueCount }: HabitLane): string {
  return active ? `${doneCount}/${dueCount}` : `${doneCount}`;
}

/** A week from its Monday, with a lane for each habit any of its days shows. */
export type HabitWeek = { start: Date; lanes: HabitLane[] };

type WeekDay = { date: Date; dayKey: DayKey };

/**
 * The lanes for each week starting at weekStarts, read from what each day
 * shows (`habitsByDay`). A week with no habit on any day has no lanes.
 */
export function habitWeeks(
  byDay: Map<DayKey, DayHabit[]>,
  weekStarts: Date[],
  today: Date,
): HabitWeek[] {
  const todayKey = localDayKey(today);
  return weekStarts.map((start) => {
    const days = dateRange(start, 7).map((date) => ({ date, dayKey: localDayKey(date) }));
    const habits = new Map<HabitID, Habit>();
    for (const { dayKey } of days) {
      for (const { habit } of byDay.get(dayKey) ?? []) habits.set(habit.id, habit);
    }
    const lanes = [...habits.values()]
      .toSorted(compareHabits)
      .map((habit) => habitLane(habit, days, byDay, todayKey));
    return { start, lanes };
  });
}

function habitLane(
  habit: Habit,
  days: WeekDay[],
  byDay: Map<DayKey, DayHabit[]>,
  todayKey: DayKey,
): HabitLane {
  let active = false;
  const laneDays = days.map(({ date, dayKey }): LaneDay => {
    const shown = byDay.get(dayKey)?.find((dayHabit) => dayHabit.habit.id === habit.id);
    if (shown?.due) active = true;
    if (shown?.done) return { date, dayKey, state: "done" };
    // ISO calendar dates have the same lexical and chronological order.
    if (!shown?.due || dayKey > todayKey) return { date, dayKey, state: "none" };
    return { date, dayKey, state: "missed" };
  });
  const doneCount = laneDays.filter((day) => day.state === "done").length;
  const dueCount = laneDays.filter((day) => day.state !== "none").length;
  return { habit, days: laneDays, doneCount, dueCount, active };
}

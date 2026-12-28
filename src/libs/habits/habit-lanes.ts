import { dateRange, localDayKey } from "../../utils/date";
import type { DayKey } from "../../utils/date";
import type { DayHabit } from "./habit-queries";
import type { Habit, HabitID } from "./habit-schema";

export type HabitLane = { habit: Habit; doneCount: number };

/** Each week's lanes, by the Monday it starts on. */
export function habitWeeks(
  byDay: Map<DayKey, DayHabit[]>,
  weekStarts: Date[],
): Map<DayKey, HabitLane[]> {
  return new Map(weekStarts.map((start) => [localDayKey(start), weekLanes(byDay, start)]));
}

function weekLanes(byDay: Map<DayKey, DayHabit[]>, weekStart: Date): HabitLane[] {
  const days = dateRange(weekStart, 7).map((date) => byDay.get(localDayKey(date)) ?? []);
  const doneCounts = new Map<HabitID, number>();
  for (const day of days) {
    for (const { habit, done } of day) {
      if (done) doneCounts.set(habit.id, (doneCounts.get(habit.id) ?? 0) + 1);
    }
  }
  const habits = days.find((day) => day.length > 0) ?? [];
  return habits.flatMap(({ habit }) => {
    const doneCount = doneCounts.get(habit.id) ?? 0;
    return doneCount > 0 ? [{ habit, doneCount }] : [];
  });
}

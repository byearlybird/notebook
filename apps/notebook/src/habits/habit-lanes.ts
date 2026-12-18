import { dateRange, localDayKey } from "@studio/utils";
import type { DayKey } from "@studio/utils";
import type { DayHabit } from "./habit-queries";
import type { Habit, HabitID } from "./habit-schema";

export type HabitLane = { habit: Habit; doneCount: number };

export type HabitWeek = { start: Date; lanes: HabitLane[] };

export function habitWeeks(byDay: Map<DayKey, DayHabit[]>, weekStarts: Date[]): HabitWeek[] {
  return weekStarts.map((start) => {
    const days = dateRange(start, 7).map((date) => byDay.get(localDayKey(date)) ?? []);
    const doneCounts = new Map<HabitID, number>();
    for (const day of days) {
      for (const { habit, done } of day) {
        if (done) doneCounts.set(habit.id, (doneCounts.get(habit.id) ?? 0) + 1);
      }
    }
    const habits = days.find((day) => day.length > 0) ?? [];
    const lanes = habits.flatMap(({ habit }) => {
      const doneCount = doneCounts.get(habit.id) ?? 0;
      return doneCount > 0 ? [{ habit, doneCount }] : [];
    });
    return { start, lanes };
  });
}

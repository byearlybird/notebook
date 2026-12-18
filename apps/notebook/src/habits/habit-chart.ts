import { localDayKey } from "@studio/utils";
import type { DayKey } from "@studio/utils";
import type { DayHabit } from "./habit-queries";
import type { Habit, HabitID } from "./habit-schema";

export type HabitStripDay = { date: Date; done: boolean };

export type HabitStrip = { habit: Habit; days: HabitStripDay[]; doneCount: number };

/** One strip per habit, in the habits' own order, with a day for each of `dates`. */
export function habitStrips(byDay: Map<DayKey, DayHabit[]>, dates: Date[]): HabitStrip[] {
  const strips = new Map<HabitID, HabitStrip>();
  for (const date of dates) {
    for (const { habit, done } of byDay.get(localDayKey(date)) ?? []) {
      let strip = strips.get(habit.id);
      if (!strip) {
        strip = { habit, days: [], doneCount: 0 };
        strips.set(habit.id, strip);
      }
      strip.days.push({ date, done });
      if (done) strip.doneCount += 1;
    }
  }
  return [...strips.values()];
}

/** Days done in each run of seven, for `days` that start on a Monday. */
export function doneByWeek(days: HabitStripDay[]): number[] {
  const counts: number[] = [];
  for (let start = 0; start < days.length; start += 7) {
    counts.push(days.slice(start, start + 7).filter((day) => day.done).length);
  }
  return counts;
}

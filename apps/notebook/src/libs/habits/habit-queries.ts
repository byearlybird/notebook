import { compareStrings } from "@studio/utils";
import type { DayKey, DaySpan } from "@studio/utils";
import type { ReadTx } from "@byearlybird/starling-client/worker";
import { recordsIn } from "../collections";
import type { Habit, HabitCollections, HabitCompletion, HabitID } from "./habit-schema";

const { rows } = recordsIn<HabitCollections>();

export type DayHabit = { habit: Habit; done: boolean };

export type HabitRows = { habits: Habit[]; completions: HabitCompletion[] };

function compareHabits(left: Habit, right: Habit): number {
  if (left.createdAt !== right.createdAt) return left.createdAt < right.createdAt ? -1 : 1;
  return compareStrings(left.id, right.id);
}

export function habitsByDay(
  { habits, completions }: HabitRows,
  dayKeys: DayKey[],
): Map<DayKey, DayHabit[]> {
  const doneOn = new Map<DayKey, Set<HabitID>>();
  for (const { habitId, date } of completions) {
    const done = doneOn.get(date);
    if (done) done.add(habitId);
    else doneOn.set(date, new Set([habitId]));
  }
  const byDay = new Map<DayKey, DayHabit[]>();
  for (const dayKey of dayKeys) {
    const doneIds = doneOn.get(dayKey);
    byDay.set(
      dayKey,
      habits.map((habit) => ({ habit, done: doneIds?.has(habit.id) ?? false })),
    );
  }
  return byDay;
}

export function readHabits(tx: ReadTx<HabitCollections>): Habit[] {
  return rows(tx, "habits").toSorted(compareHabits);
}

export function readHabitRows(tx: ReadTx<HabitCollections>, span: DaySpan | undefined): HabitRows {
  return {
    habits: readHabits(tx),
    completions: span
      ? rows(tx, "habitCompletions", {
          where: { date: { gte: span.first, lte: span.last } },
          orderBy: { date: "asc" },
        })
      : [],
  };
}

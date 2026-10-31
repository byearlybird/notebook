import type { ReadTransaction } from "@byearlybird/starling-client";
import type { DayKey, DaySpan } from "@studio/utils";
import type { collections } from "../db";
import { compareStrings } from "../entries/entry-model";
import type { Habit, HabitCompletion, HabitID } from "./habit-schema";

/** A habit as one day shows it. */
export type DayHabit = { habit: Habit; done: boolean };

export type HabitRows = { habits: Habit[]; completions: HabitCompletion[] };

/** Oldest first, so a new habit joins the end of the row. */
export function compareHabits(left: Habit, right: Habit): number {
  if (left.createdAt !== right.createdAt) return left.createdAt < right.createdAt ? -1 : 1;
  return compareStrings(left.id, right.id);
}

/**
 * The habits each day shows, keyed by day, and whether each was done:
 * every active habit created on or before that day, and any archived habit done
 * on it.
 */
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
  const ordered = habits.toSorted(compareHabits);
  const byDay = new Map<DayKey, DayHabit[]>();
  for (const dayKey of dayKeys) {
    // ISO calendar dates have the same lexical and chronological order.
    const done = doneOn.get(dayKey) ?? new Set<HabitID>();
    const shown = ordered.filter((habit) =>
      habit.archived ? done.has(habit.id) : habit.createdOn <= dayKey,
    );
    byDay.set(
      dayKey,
      shown.map((habit) => ({ habit, done: done.has(habit.id) })),
    );
  }
  return byDay;
}

type Tx = ReadTransaction<typeof collections>;

/** The habits not archived, oldest first. */
export function readActiveHabits(tx: Tx): Promise<Habit[]> {
  return tx.query("habits", {
    where: { archived: false },
    // createdAt, then ID, both by code unit: the order compareHabits gives.
    orderBy: { field: "createdAt" },
  });
}

/** Every habit, and the completions on the days of span. */
export async function readHabitRows(tx: Tx, span: DaySpan | undefined): Promise<HabitRows> {
  return {
    habits: await tx.query("habits"),
    completions: span
      ? await tx.query("habitCompletions", {
          where: { date: { gte: span.first, lte: span.last } },
          // Ordering by the indexed field turns the bounds into an index range, not a full scan.
          orderBy: { field: "date" },
        })
      : [],
  };
}

import { useLastRead, useLiveQuery } from "@studio/app";
import { daySpan, localDayKey } from "@studio/utils";
import type { DayKey } from "@studio/utils";
import { useMemo } from "react";
import { compareStrings } from "../entries/entry-model";
import { useNotebookSpace } from "../entries/use-notebook";
import type { Habit, HabitCompletion, HabitID } from "./habit-schema";

/** A habit as one day shows it. */
export type DayHabit = { habit: Habit; done: boolean };

type HabitRows = { habits: Habit[]; completions: HabitCompletion[] };

// A stable result while the query first loads, so memoized readers don't rerun.
const NO_HABITS: Habit[] = [];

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

/** The habits not archived, oldest first. */
export function useActiveHabits(): Habit[] {
  const habits = useLiveQuery(
    useNotebookSpace(),
    async (tx) =>
      await tx.query("habits", {
        where: { archived: false },
        // createdAt, then ID, both by code unit: the order compareHabits gives.
        orderBy: { field: "createdAt" },
      }),
    [],
  );
  return habits ?? NO_HABITS;
}

/** The habits each of dates shows, keyed by day; undefined until the first read. */
export function useDayHabits(dates: Date[]): Map<DayKey, DayHabit[]> | undefined {
  const space = useNotebookSpace();
  const dayKeys = useMemo(() => dates.map(localDayKey), [dates]);
  const span = daySpan(dates);
  const latest = useLiveQuery(
    space,
    async (tx) => ({
      habits: await tx.query("habits"),
      completions: span
        ? await tx.query("habitCompletions", {
            where: { date: { gte: span.first, lte: span.last } },
            // Ordering by the indexed field turns the bounds into an index range, not a full scan.
            orderBy: { field: "date" },
          })
        : [],
    }),
    [span?.first, span?.last],
  );
  // As with entries, the last rows stay on screen while a wider window of days
  // reads, so the habits don't blink out each time more days are added.
  const stored = useLastRead(latest);

  return useMemo(() => stored && habitsByDay(stored, dayKeys), [stored, dayKeys]);
}

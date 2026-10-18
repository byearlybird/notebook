import { useQuery } from "@byearlybird/starling-react";
import { localDayKey } from "@studio/utils";
import { useEffect, useMemo, useState } from "react";
import { useNotebookSpace } from "../entries/use-notebook.ts";
import type { Habit, HabitCompletion } from "./habit-schema.ts";

/** A habit as one day shows it. */
export type DayHabit = { habit: Habit; done: boolean };

type HabitRows = { habits: Habit[]; completions: HabitCompletion[] };

// Stable results while a query first loads, so memoized readers don't rerun.
const NO_HABITS: Habit[] = [];
const NO_HABIT_ROWS: HabitRows = { habits: NO_HABITS, completions: [] };

/** Oldest first, so a new habit joins the end of the row. */
function compareHabits(left: Habit, right: Habit): number {
  if (left.createdAt !== right.createdAt) return left.createdAt < right.createdAt ? -1 : 1;
  return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
}

/**
 * The habits each day shows, keyed by `localDayKey`, and whether each was done:
 * every active habit created on or before that day, and any archived habit done
 * on it.
 */
export function habitsByDay(
  { habits, completions }: HabitRows,
  dayKeys: string[],
): Map<string, DayHabit[]> {
  const doneOn = new Map<string, Set<string>>();
  for (const { habitId, date } of completions) {
    const done = doneOn.get(date);
    if (done) done.add(habitId);
    else doneOn.set(date, new Set([habitId]));
  }
  const ordered = habits.toSorted(compareHabits);
  const byDay = new Map<string, DayHabit[]>();
  for (const dayKey of dayKeys) {
    // ISO calendar dates have the same lexical and chronological order.
    const done = doneOn.get(dayKey);
    const shown = ordered.filter((habit) =>
      habit.archived ? (done?.has(habit.id) ?? false) : habit.createdOn <= dayKey,
    );
    byDay.set(
      dayKey,
      shown.map((habit) => ({ habit, done: done?.has(habit.id) ?? false })),
    );
  }
  return byDay;
}

/** The habits not archived, oldest first. */
export function useActiveHabits(): Habit[] {
  const space = useNotebookSpace();
  const query = useQuery(
    space,
    async (tx) => (await tx.query("habits", { filter: (q) => q.eq("archived", false) })).data,
    [space],
  );
  const error = query.kind === "error" ? query.error : undefined;
  useEffect(() => {
    if (error !== undefined) console.error("Failed to read habits", error);
  }, [error]);
  const habits = query.kind === "loading" ? undefined : query.data;
  return useMemo(() => habits?.toSorted(compareHabits) ?? NO_HABITS, [habits]);
}

/** The habits each of dates shows, keyed by `localDayKey`. */
export function useDayHabits(dates: Date[]): Map<string, DayHabit[]> {
  const space = useNotebookSpace();
  const dayKeys = useMemo(() => dates.map(localDayKey), [dates]);
  const first = dayKeys[0] ?? "";
  const last = dayKeys.at(-1) ?? "";
  const query = useQuery(
    space,
    async (tx) => ({
      habits: (await tx.query("habits")).data,
      completions: (
        await tx.query("habitCompletions", {
          filter: (q) => q.and(q.gte("date", first), q.lte("date", last)),
        })
      ).data,
    }),
    [space, first, last],
  );
  // As with entries, the last rows stay on screen while a wider window of days
  // reads, so the habits don't blink out each time more days are added.
  const [stored, setStored] = useState(NO_HABIT_ROWS);
  const latest = query.kind === "loading" ? undefined : query.data;
  if (latest !== undefined && latest !== stored) setStored(latest);
  const error = query.kind === "error" ? query.error : undefined;
  useEffect(() => {
    if (error !== undefined) console.error("Failed to read habits", error);
  }, [error]);

  return useMemo(() => habitsByDay(stored, dayKeys), [stored, dayKeys]);
}

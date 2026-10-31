import { useLastRead, useLiveQuery } from "@studio/app";
import {
  habitsByDay,
  readActiveHabits,
  readHabitRows,
} from "@studio/notebook-core/habits/habit-queries";
import type { DayHabit } from "@studio/notebook-core/habits/habit-queries";
import type { Habit } from "@studio/notebook-core/habits/habit-schema";
import { daySpan, localDayKey } from "@studio/utils";
import type { DayKey } from "@studio/utils";
import { useMemo } from "react";
import { useNotebookSpace } from "../entries/use-notebook";

// A stable result while the query first loads, so memoized readers don't rerun.
const NO_HABITS: Habit[] = [];

/** The habits not archived, oldest first. */
export function useActiveHabits(): Habit[] {
  const habits = useLiveQuery(useNotebookSpace(), readActiveHabits, []);
  return habits ?? NO_HABITS;
}

/** The habits each of dates shows, keyed by day; undefined until the first read. */
export function useDayHabits(dates: Date[]): Map<DayKey, DayHabit[]> | undefined {
  const space = useNotebookSpace();
  const dayKeys = useMemo(() => dates.map(localDayKey), [dates]);
  const span = daySpan(dates);
  const latest = useLiveQuery(space, (tx) => readHabitRows(tx, span), [span?.first, span?.last]);
  // As with entries, the last rows stay on screen while a wider window of days
  // reads, so the habits don't blink out each time more days are added.
  const stored = useLastRead(latest);

  return useMemo(() => stored && habitsByDay(stored, dayKeys), [stored, dayKeys]);
}

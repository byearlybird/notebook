import { save, useLastRead } from "@studio/app";
import { habitsByDay, summarizeHabits } from "./habit-queries";
import type { DayHabit, HabitSummary } from "./habit-queries";
import type { Habit } from "./habit-schema";
import { daySpan, localDayKey } from "@studio/utils";
import type { DayKey } from "@studio/utils";
import { useEffect, useMemo } from "react";
import { useHabitActions, useNotebookQuery } from "../entries/use-notebook";

/**
 * Every habit, oldest first, with its days done; undefined until the first read.
 * Reads nothing until open, since it reads every completion again on each one marked.
 */
export function useHabitSummaries(open: boolean): HabitSummary[] | undefined {
  const rows = useNotebookQuery("allHabitRows", open ? [] : null);
  return useMemo(() => rows && summarizeHabits(rows), [rows]);
}

/** Every habit, active and archived, leaving out those merged into another; undefined until the first read. */
export function useHabits(): Habit[] | undefined {
  return useNotebookQuery("habits", []);
}

/** The habits each of dates shows, keyed by day; undefined until the first read. */
export function useDayHabits(dates: Date[]): Map<DayKey, DayHabit[]> | undefined {
  const dayKeys = useMemo(() => dates.map(localDayKey), [dates]);
  const span = daySpan(dates);
  const latest = useNotebookQuery("habitRows", [span]);
  // As with entries, the last rows stay on screen while a wider window of days
  // reads, so the habits don't blink out each time more days are added.
  const stored = useLastRead(latest);

  return useMemo(() => stored && habitsByDay(stored, dayKeys), [stored, dayKeys]);
}

/**
 * Folds habits that share a name into one each time the notebook opens: those
 * added before a name was one habit, and those two devices added offline.
 */
export function useMergeDuplicateHabits(): void {
  const { mergeDuplicateHabits } = useHabitActions();
  useEffect(() => save(mergeDuplicateHabits()), [mergeDuplicateHabits]);
}

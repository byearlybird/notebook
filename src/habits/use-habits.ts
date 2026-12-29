import { useMemo } from "react";
import { daySpan, localDayKey } from "../utils/date";
import type { DayKey } from "../utils/date";
import { useNotebookQuery } from "../use-notebook";
import { habitsByDay } from "../libs/habits/habit-queries";
import type { DayHabit } from "../libs/habits/habit-queries";

export function useDayHabits(dates: Date[]): Map<DayKey, DayHabit[]> | undefined {
  const dayKeys = useMemo(() => dates.map(localDayKey), [dates]);
  const span = daySpan(dates);
  const stored = useNotebookQuery("habitRows", [span]);

  return useMemo(() => stored && habitsByDay(stored, dayKeys), [stored, dayKeys]);
}

import { useLastRead } from "@studio/app";
import { daySpan, localDayKey } from "@studio/utils";
import type { DayKey } from "@studio/utils";
import { useMemo } from "react";
import { useNotebookQuery } from "../entries/use-notebook";
import { habitsByDay } from "./habit-queries";
import type { DayHabit } from "./habit-queries";

export function useDayHabits(dates: Date[]): Map<DayKey, DayHabit[]> | undefined {
  const dayKeys = useMemo(() => dates.map(localDayKey), [dates]);
  const span = daySpan(dates);
  const latest = useNotebookQuery("habitRows", [span]);
  const stored = useLastRead(latest);

  return useMemo(() => stored && habitsByDay(stored, dayKeys), [stored, dayKeys]);
}

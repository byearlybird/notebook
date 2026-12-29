import { useMemo } from "react";
import { daySpan } from "../utils/date";
import type { DayKey } from "../utils/date";
import { useNotebookQuery } from "../use-notebook";
import { newestByWeek } from "../libs/recaps/recap-week";
import type { Recap } from "../libs/recaps/recap-schema";

const NO_RECAPS = new Map<DayKey, Recap>();

export function useWeekRecaps(dates: Date[]): Map<DayKey, Recap> {
  const span = daySpan(dates);
  const stored = useNotebookQuery("weekRecaps", span ? [span] : null);
  return useMemo(() => (stored ? newestByWeek(stored) : NO_RECAPS), [stored]);
}

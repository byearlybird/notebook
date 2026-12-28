import { useMemo } from "react";
import { useLastRead } from "../shared/use-last-read";
import { daySpan } from "../utils/date";
import type { DayKey } from "../utils/date";
import { useNotebookQuery } from "../use-notebook";
import { newestByWeek } from "../libs/recaps/recap-week";
import type { Recap } from "../libs/recaps/recap-schema";

const NO_RECAPS = new Map<DayKey, Recap>();

export function useWeekRecaps(dates: Date[]): Map<DayKey, Recap> {
  const span = daySpan(dates);
  const latest = useNotebookQuery("weekRecaps", span ? [span] : null);
  const stored = useLastRead(latest);
  return useMemo(() => (stored ? newestByWeek(stored) : NO_RECAPS), [stored]);
}

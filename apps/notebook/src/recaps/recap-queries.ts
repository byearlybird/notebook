import { useLastRead } from "@studio/app";
import { daySpan } from "@studio/utils";
import type { DayKey } from "@studio/utils";
import { useMemo } from "react";
import { useNotebookQuery } from "../entries/use-notebook";
import { newestByWeek } from "./recap-week";
import type { Recap } from "./recap-schema";

const NO_RECAPS = new Map<DayKey, Recap>();

export function useWeekRecaps(dates: Date[]): Map<DayKey, Recap> {
  const span = daySpan(dates);
  const latest = useNotebookQuery("weekRecaps", span ? [span] : null);
  const stored = useLastRead(latest);
  return useMemo(() => (stored ? newestByWeek(stored) : NO_RECAPS), [stored]);
}

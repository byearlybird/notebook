import { useLastRead, useLiveQuery } from "@studio/app";
import { daySpan } from "@studio/utils";
import type { DayKey } from "@studio/utils";
import { useMemo } from "react";
import { useNotebookSpace } from "../entries/use-notebook";
import { newestByWeek } from "./recap-week";
import type { Recap } from "@studio/notebook-core/recaps/recap-schema";

const NO_RECAPS = new Map<DayKey, Recap>();

/** The recap of each week that begins among dates, keyed by its `weekStart`. */
export function useWeekRecaps(dates: Date[]): Map<DayKey, Recap> {
  const span = daySpan(dates);
  const latest = useLiveQuery(
    useNotebookSpace(),
    async (tx) => {
      if (!span) return [];
      return await tx.query("recaps", {
        where: { weekStart: { gte: span.first, lte: span.last } },
        // Ordering by the indexed field turns the bounds into an index range, not a full scan.
        orderBy: { field: "weekStart" },
      });
    },
    [span?.first, span?.last],
  );
  // As with entries, the last recaps stay on screen while a wider window reads.
  const stored = useLastRead(latest);
  return useMemo(() => (stored ? newestByWeek(stored) : NO_RECAPS), [stored]);
}

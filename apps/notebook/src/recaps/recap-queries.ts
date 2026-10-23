import { useLastRead, useLiveQuery } from "@studio/app";
import { localDayKey } from "@studio/utils";
import { useMemo } from "react";
import { useNotebookSpace } from "../entries/use-notebook.ts";
import { newestByWeek } from "./recap-week.ts";
import type { Recap } from "./recap-schema.ts";

const NO_RECAPS = new Map<string, Recap>();

/** The recap of each week that begins among dates, keyed by its `weekStart`. */
export function useWeekRecaps(dates: Date[]): Map<string, Recap> {
  const firstDate = dates[0];
  const lastDate = dates.at(-1);
  const first = firstDate ? localDayKey(firstDate) : "";
  const last = lastDate ? localDayKey(lastDate) : "";
  const latest = useLiveQuery(
    useNotebookSpace(),
    async (tx) =>
      (
        await tx.query("recaps", {
          filter: (q) => q.and(q.gte("weekStart", first), q.lte("weekStart", last)),
        })
      ).data,
    [first, last],
  );
  // As with entries, the last recaps stay on screen while a wider window reads.
  const stored = useLastRead(latest);
  return useMemo(() => (stored ? newestByWeek(stored) : NO_RECAPS), [stored]);
}

import { useStore } from "@nanostores/react";
import { useLastRead, useLiveQuery } from "@studio/app";
import { homeDays, readHomeRows } from "./entry-queries";
import { keepUnchangedDays } from "./entry-model";
import type { EntryDay } from "./entry-model";
import type { Entry } from "./entry-schema";
import { daySpan } from "@studio/utils";
import { useEffect, useMemo, useState } from "react";
import { $unsavedEntries, $unsavedMoves, confirmUnsaved, withUnsaved } from "./unsaved-entries";
import { useNotebookSpace } from "./use-notebook";

// A stable result while a query first loads, so memoized readers don't rerun.
const NO_ENTRIES: Entry[] = [];

/**
 * Each of dates with its entries, from one read with unsaved writes laid over
 * it. It is the only read that confirms unsaved rows: a second would confirm a
 * new row's stand-in away while this one still lacked the row, which would
 * drop out of its day, caret and all, until this read caught up.
 */
export function useHomeEntries(dates: Date[]): EntryDay[] {
  const span = daySpan(dates);
  const latest = useLiveQuery(useNotebookSpace(), (tx) => readHomeRows(tx, span), [
    span?.first,
    span?.last,
  ]);
  // A new span of days starts from a loading state; the last rows stay on
  // screen until it reads, and `homeDays` picks its roots, so none show out of place.
  const stored = useLastRead(latest) ?? NO_ENTRIES;
  const unsaved = useStore($unsavedEntries);

  // Once the stored rows are on screen, the unsaved rows standing in for them go.
  useEffect(() => confirmUnsaved(stored), [stored]);

  const moves = useStore($unsavedMoves);
  const rows = useMemo(() => withUnsaved(stored, unsaved, moves), [stored, unsaved, moves]);
  const builtDays = useMemo(() => homeDays(rows, dates), [dates, rows]);
  // Set during render, as `useLastRead` does, so the days shown are never a render behind.
  const [shown, setShown] = useState({ from: builtDays, days: builtDays });
  if (shown.from !== builtDays) {
    setShown({ from: builtDays, days: keepUnchangedDays(shown.days, builtDays) });
  }
  return shown.days;
}

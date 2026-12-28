import { useStore } from "@nanostores/react";
import { useEffect, useMemo, useState } from "react";
import { useLastRead } from "../shared/use-last-read";
import { homeDays } from "../libs/entries/entry-queries";
import { keepUnchangedDays } from "../libs/entries/entry-model";
import type { EntryDay } from "../libs/entries/entry-model";
import type { Entry } from "../libs/entries/entry-schema";
import { daySpan } from "../utils/date";
import { $unsavedEntries, $unsavedMoves, confirmUnsaved, withUnsaved } from "./unsaved-entries";
import { useNotebookQuery } from "../use-notebook";

const NO_ENTRIES: Entry[] = [];

/**
 * The only read that confirms unsaved rows: a second would confirm a new row's stand-in away while
 * this one still lacked the row, which would drop out of its day, caret and all, until this read
 * caught up.
 */
export function useHomeEntries(dates: Date[]): EntryDay[] {
  const span = daySpan(dates);
  const latest = useNotebookQuery("homeRows", [span]);
  const stored = useLastRead(latest) ?? NO_ENTRIES;
  const unsaved = useStore($unsavedEntries);

  useEffect(() => confirmUnsaved(stored), [stored]);

  const moves = useStore($unsavedMoves);
  const rows = useMemo(() => withUnsaved(stored, unsaved, moves), [stored, unsaved, moves]);
  const builtDays = useMemo(() => homeDays(rows, dates), [dates, rows]);
  const [shown, setShown] = useState({ from: builtDays, days: builtDays });
  if (shown.from !== builtDays) {
    setShown({ from: builtDays, days: keepUnchangedDays(shown.days, builtDays) });
  }
  return shown.days;
}

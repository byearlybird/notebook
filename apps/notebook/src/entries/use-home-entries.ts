import { useLastRead, useLiveQuery } from "@studio/app";
import { homeDays, pinnedTrees, readHomeRows } from "@studio/notebook-core/entries/entry-queries";
import type { EntryDay, EntryNode } from "@studio/notebook-core/entries/entry-model";
import type { Entry } from "@studio/notebook-core/entries/entry-schema";
import { daySpan } from "@studio/utils";
import { useEffect, useMemo } from "react";
import { confirmUnsaved, useUnsavedEntries, withUnsaved } from "./unsaved-entries";
import { useNotebookSpace } from "./use-notebook";

// A stable result while a query first loads, so memoized readers don't rerun.
const NO_ENTRIES: Entry[] = [];

/** Home's entries: the days on screen, each with a row, and every pinned tree, oldest day first. */
type HomeEntries = { days: EntryDay[]; pinned: EntryNode[] };

/**
 * Home's entries, from one read with unsaved writes laid over it. A pinned
 * entry on a day on screen shows both there and in Pinned, so the two views
 * must share a read: with one each, the first to land would confirm a new
 * row's unsaved stand-in away while the other still lacked the row, which
 * would drop out of that view, caret and all, until its own read caught up.
 */
export function useHomeEntries(dates: Date[]): HomeEntries {
  const span = daySpan(dates);
  const latest = useLiveQuery(useNotebookSpace(), (tx) => readHomeRows(tx, span), [
    span?.first,
    span?.last,
  ]);
  // A new span of days starts from a loading state; the last rows stay on
  // screen until it reads, and each view picks its roots, so none show out of place.
  const stored = useLastRead(latest) ?? NO_ENTRIES;
  const unsaved = useUnsavedEntries();

  // Once the stored rows are on screen, the unsaved rows standing in for them go.
  useEffect(() => confirmUnsaved(stored), [stored]);

  const rows = useMemo(() => withUnsaved(stored, unsaved), [stored, unsaved]);
  const days = useMemo(() => homeDays(rows, dates), [dates, rows]);
  const pinned = useMemo(() => pinnedTrees(rows), [rows]);
  return { days, pinned };
}

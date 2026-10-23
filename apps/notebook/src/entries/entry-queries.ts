import { useLastRead, useLiveQuery } from "@studio/app";
import { localDayKey } from "@studio/utils";
import { useEffect, useMemo } from "react";
import { wholeEntries } from "../db.ts";
import { compareEntries, nestEntries, topLevelEntries } from "./entry-model.ts";
import type { EntryDay, EntryNode } from "./entry-model.ts";
import type { Entry } from "./entry-schema.ts";
import { confirmUnsaved, useUnsavedEntries, withUnsaved } from "./unsaved-entries.ts";
import { useNotebookSpace } from "./use-notebook.ts";

// A stable result while a query first loads, so memoized readers don't rerun.
const NO_ENTRIES: Entry[] = [];

/** Roots in calendar order, then sibling order within a date. */
export function compareRoots(left: Entry, right: Entry): number {
  // ISO calendar dates have the same lexical and chronological order.
  if (left.date !== right.date) return left.date < right.date ? -1 : 1;
  return compareEntries(left, right);
}

/** The trees under the top-level rows that isShown picks, in root order. */
function nestRoots(rows: Entry[], isShown: (root: Entry) => boolean): EntryNode[] {
  const roots = topLevelEntries(rows).filter(isShown);
  return nestEntries(rows, roots.toSorted(compareRoots));
}

/** Home's entries: the days on screen, each with a row, and every pinned tree, oldest day first. */
export type HomeEntries = { days: EntryDay[]; pinned: EntryNode[] };

/**
 * Home's entries, from one read with unsaved writes laid over it. A pinned
 * entry on a day on screen shows both there and in Pinned, so the two views
 * must share a read: with one each, the first to land would confirm a new
 * row's unsaved stand-in away while the other still lacked the row, which
 * would drop out of that view, caret and all, until its own read caught up.
 * A child is filed with its root, so reading a day reads its whole trees.
 */
export function useHomeEntries(dates: Date[]): HomeEntries {
  const firstDate = dates[0];
  const lastDate = dates.at(-1);
  const first = firstDate ? localDayKey(firstDate) : "";
  const last = lastDate ? localDayKey(lastDate) : "";
  const latest = useLiveQuery(
    useNotebookSpace(),
    async (tx) => {
      const rows = wholeEntries(
        await tx.query("entries", {
          filter: (q) => q.and(q.gte("date", first), q.lte("date", last)),
        }),
      );
      const pinned = wholeEntries(
        await tx.query("entries", { filter: (q) => q.eq("pinned", true) }),
      );
      // One query a day, since a query over several days with `or` can't use the date index.
      for (const date of new Set(pinned.map((entry) => entry.date))) {
        if (date >= first && date <= last) continue;
        rows.push(
          ...wholeEntries(await tx.query("entries", { filter: (q) => q.eq("date", date) })),
        );
      }
      return rows.sort(compareEntries);
    },
    [first, last],
  );
  // A new span of days starts from a loading state; the last rows stay on
  // screen until it reads, and each view picks its roots, so none show out of place.
  const stored = useLastRead(latest) ?? NO_ENTRIES;
  const unsaved = useUnsavedEntries();

  // Once the stored rows are on screen, the unsaved rows standing in for them go.
  useEffect(() => confirmUnsaved(stored), [stored]);

  const rows = useMemo(() => withUnsaved(stored, unsaved), [stored, unsaved]);
  const days = useMemo(() => {
    const rootsByDate = new Map<string, EntryNode[]>();
    for (const node of nestRoots(rows, (root) => root.date >= first && root.date <= last)) {
      const dateRoots = rootsByDate.get(node.date);
      if (dateRoots) dateRoots.push(node);
      else rootsByDate.set(node.date, [node]);
    }
    return dates.map((date) => {
      const key = localDayKey(date);
      return { key, date, entries: rootsByDate.get(key) ?? [] };
    });
  }, [dates, rows, first, last]);
  const pinned = useMemo(() => nestRoots(rows, (root) => root.pinned), [rows]);
  return { days, pinned };
}

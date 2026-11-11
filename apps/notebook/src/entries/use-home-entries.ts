import { useLastRead, useLiveQuery } from "@studio/app";
import { homeDays, pinnedTrees, readHomeRows } from "@studio/notebook-core/entries/entry-queries";
import type { EntryDay, EntryNode } from "@studio/notebook-core/entries/entry-model";
import type { Entry } from "@studio/notebook-core/entries/entry-schema";
import { daySpan } from "@studio/utils";
import type { NotebookSpace } from "@studio/notebook-core/db";
import { createContext, useMemo } from "react";
import { nextStorageTick } from "./storage-tick";
import { useNotebookSpace } from "./use-notebook";

type HomeRead = { rows: Entry[]; readTick: number };

// A stable result while a query first loads, so memoized readers don't rerun.
const NOTHING_READ: HomeRead = { rows: [], readTick: 0 };

/**
 * Each space's last read, kept after Home closes: coming back to Home shows
 * these rows at once rather than empty days until the read lands, a moment
 * later. Until it does they can miss what another tab of the app changed.
 */
const lastReads = new WeakMap<NotebookSpace, HomeRead>();

/**
 * Home's entries: the days on screen, each with a row, and every pinned tree,
 * oldest day first, with the storage tick of the read they came from.
 */
type HomeEntries = {
  days: EntryDay[];
  pinned: EntryNode[];
  readTick: number;
  /** False until the entries have been read once, while days and pinned are empty of them. */
  loaded: boolean;
};

/** The storage tick of the read Home's entries came from, for the editors that show them. */
export const HomeReadTick = createContext(0);

/**
 * Home's entries, from one read. A pinned entry on a day on screen shows both
 * there and in Pinned, so the two views share a read rather than each showing
 * the entry as of a different moment.
 */
export function useHomeEntries(dates: Date[]): HomeEntries {
  const span = daySpan(dates);
  const space = useNotebookSpace();
  const latest = useLiveQuery(
    space,
    async (tx) => {
      // Taken inside the read's transaction, before any write that follows it.
      const readTick = nextStorageTick();
      return { rows: await readHomeRows(tx, span), readTick };
    },
    [span?.first, span?.last],
  );
  // A new span of days starts from a loading state; the last rows stay on
  // screen until it reads, and each view picks its roots, so none show out of place.
  const read = useLastRead(latest);
  if (read) lastReads.set(space, read);
  const shown = read ?? lastReads.get(space);
  const { rows, readTick } = shown ?? NOTHING_READ;

  const days = useMemo(() => homeDays(rows, dates), [dates, rows]);
  const pinned = useMemo(() => pinnedTrees(rows), [rows]);
  return { days, pinned, readTick, loaded: shown !== undefined };
}

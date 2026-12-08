import { daySpan, localDayKey } from "@studio/utils";
import type { DayKey, DaySpan } from "@studio/utils";
import { rows } from "../records";
import type { NotebookRead } from "../records";
import { compareEntries, nestEntries, topLevelEntries } from "./entry-model";
import type { EntryDay, EntryNode } from "./entry-model";
import type { Entry } from "./entry-schema";

/** Roots in calendar order, then sibling order within a date. */
export function compareRoots(left: Entry, right: Entry): number {
  // ISO calendar dates have the same lexical and chronological order.
  if (left.date !== right.date) return left.date < right.date ? -1 : 1;
  return compareEntries(left, right);
}

/**
 * The rows Home shows, in entry order: every entry on a day of span. A child is
 * filed with its root, so reading a day reads its whole trees.
 */
export function readHomeRows(tx: NotebookRead, span: DaySpan | undefined): Entry[] {
  if (!span) return [];
  return rows(tx, "entries", {
    where: { date: { gte: span.first, lte: span.last } },
  }).sort(compareEntries);
}

/** The earliest day with an entry, or null with none written. */
export function readEarliestEntryDay(tx: NotebookRead): DayKey | null {
  const [earliest] = rows(tx, "entries", { orderBy: { date: "asc" }, limit: 1 });
  return earliest?.date ?? null;
}

/** Each of dates, in order, with the trees rooted on it among rows. */
export function homeDays(rows: Entry[], dates: Date[]): EntryDay[] {
  const span = daySpan(dates);
  const rootsByDate = new Map<DayKey, EntryNode[]>();
  const onScreen = (root: Entry) =>
    span !== undefined && root.date >= span.first && root.date <= span.last;
  // Unsaved rows are shared by every view, so some here can be for other days.
  const roots = topLevelEntries(rows).filter(onScreen).toSorted(compareRoots);
  for (const node of nestEntries(rows, roots)) {
    const dateRoots = rootsByDate.get(node.date);
    if (dateRoots) dateRoots.push(node);
    else rootsByDate.set(node.date, [node]);
  }
  return dates.map((date) => {
    const key = localDayKey(date);
    return { key, date, entries: rootsByDate.get(key) ?? [] };
  });
}

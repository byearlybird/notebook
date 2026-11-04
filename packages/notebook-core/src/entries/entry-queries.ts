import type { ReadTransaction } from "@byearlybird/starling-client";
import { daySpan, localDayKey } from "@studio/utils";
import type { DayKey, DaySpan } from "@studio/utils";
import type { collections } from "../db";
import { compareEntries, nestEntries, topLevelEntries } from "./entry-model";
import type { EntryDay, EntryNode } from "./entry-model";
import type { Entry } from "./entry-schema";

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

/**
 * The rows Home shows, in entry order: every entry on a day of span, and every
 * pinned entry with the rest of its day. One read serves both the days and
 * Pinned, since a pinned entry on a day on screen shows in both. A child is
 * filed with its root, so reading a day reads its whole trees.
 */
export async function readHomeRows(
  tx: ReadTransaction<typeof collections>,
  span: DaySpan | undefined,
): Promise<Entry[]> {
  const rows = span
    ? await tx.query("entries", {
        where: { date: { gte: span.first, lte: span.last } },
        // Ordering by the indexed field turns the bounds into an index range, not a full scan.
        orderBy: { field: "date" },
      })
    : [];
  const pinned = await tx.query("entries", { where: { pinned: true } });
  // One query a day, since a query over several days with `or` can't use the date index.
  for (const date of new Set(pinned.map((entry) => entry.date))) {
    if (span && date >= span.first && date <= span.last) continue;
    rows.push(...(await tx.query("entries", { where: { date } })));
  }
  return rows.sort(compareEntries);
}

/** The earliest day with an entry, or null with none written. */
export async function readEarliestEntryDay(
  tx: ReadTransaction<typeof collections>,
): Promise<DayKey | null> {
  const [earliest] = await tx.query("entries", { orderBy: { field: "date" }, limit: 1 });
  return earliest?.date ?? null;
}

/** Each of dates, in order, with the trees rooted on it among rows. */
export function homeDays(rows: Entry[], dates: Date[]): EntryDay[] {
  const span = daySpan(dates);
  const rootsByDate = new Map<DayKey, EntryNode[]>();
  const onScreen = (root: Entry) =>
    span !== undefined && root.date >= span.first && root.date <= span.last;
  for (const node of nestRoots(rows, onScreen)) {
    const dateRoots = rootsByDate.get(node.date);
    if (dateRoots) dateRoots.push(node);
    else rootsByDate.set(node.date, [node]);
  }
  return dates.map((date) => {
    const key = localDayKey(date);
    return { key, date, entries: rootsByDate.get(key) ?? [] };
  });
}

/** Every pinned tree among rows, oldest day first. */
export function pinnedTrees(rows: Entry[]): EntryNode[] {
  return nestRoots(rows, (root) => root.pinned);
}

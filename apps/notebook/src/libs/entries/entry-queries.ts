import { daySpan, localDayKey } from "@studio/utils";
import type { DayKey, DaySpan } from "@studio/utils";
import type { ReadTx } from "@byearlybird/starling-client/worker";
import { recordsIn } from "../collections";
import { compareEntries, nestEntries, topLevelEntries } from "./entry-model";
import type { EntryDay, EntryNode } from "./entry-model";
import type { Entry, EntryCollections } from "./entry-schema";

const { rows } = recordsIn<EntryCollections>();

export function compareRoots(left: Entry, right: Entry): number {
  if (left.date !== right.date) return left.date < right.date ? -1 : 1;
  return compareEntries(left, right);
}

export function readHomeRows(tx: ReadTx<EntryCollections>, span: DaySpan | undefined): Entry[] {
  if (!span) return [];
  return rows(tx, "entries", {
    where: { date: { gte: span.first, lte: span.last } },
  }).sort(compareEntries);
}

export function readEarliestEntryDay(tx: ReadTx<EntryCollections>): DayKey | null {
  const [earliest] = rows(tx, "entries", { orderBy: { date: "asc" }, limit: 1 });
  return earliest?.date ?? null;
}

export function homeDays(rows: Entry[], dates: Date[]): EntryDay[] {
  const span = daySpan(dates);
  const rootsByDate = new Map<DayKey, EntryNode[]>();
  const onScreen = (root: Entry) =>
    span !== undefined && root.date >= span.first && root.date <= span.last;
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

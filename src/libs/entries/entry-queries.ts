import type { ReadTx } from "@byearlybird/starling-client/worker";
import { compareStrings } from "../../utils/compare-strings";
import { groupedBy } from "../../utils/grouped-by";
import { daySpan, localDayKey } from "../../utils/date";
import type { DayKey, DaySpan } from "../../utils/date";
import { recordsIn } from "../collections";
import { compareEntries, nestEntries, topLevelEntries } from "./entry-model";
import type { EntryDay } from "./entry-model";
import type { Entry, EntryCollections } from "./entry-schema";

const { rows } = recordsIn<EntryCollections>();

export function compareRoots(left: Entry, right: Entry): number {
  return compareStrings(left.date, right.date) || compareEntries(left, right);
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
  const onScreen = (root: Entry) =>
    span !== undefined && root.date >= span.first && root.date <= span.last;
  const roots = topLevelEntries(rows).filter(onScreen).toSorted(compareRoots);
  const rootsByDate = groupedBy(nestEntries(rows, roots), (root) => root.date);
  return dates.map((date) => {
    const key = localDayKey(date);
    return { key, date, entries: rootsByDate.get(key) ?? [] };
  });
}

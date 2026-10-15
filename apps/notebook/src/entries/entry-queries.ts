import { useQuery } from "@byearlybird/starling-react";
import { localDayKey } from "@studio/utils";
import { useEffect, useMemo, useState } from "react";
import { wholeEntries } from "../db.ts";
import { compareEntries, nestEntries, topLevelEntries } from "./entry-model.ts";
import type { EntryDay, EntryNode } from "./entry-model.ts";
import type { Entry, EntryPeriod } from "./entry-schema.ts";
import { confirmUnsaved, useUnsavedEntries, withUnsaved } from "./unsaved-entries.ts";
import { useNotebookSpace } from "./use-notebook.ts";

// A stable result while a query first loads, so memoized readers don't rerun.
const NO_ENTRIES: Entry[] = [];

/** Roots in calendar order, then sibling order within a date. */
function compareRoots(left: Entry, right: Entry): number {
  // ISO calendar dates have the same lexical and chronological order.
  if (left.date !== right.date) return left.date < right.date ? -1 : 1;
  return compareEntries(left, right);
}

/**
 * The trees filed under period from first to last. With carryIncompleteTasks,
 * incomplete root tasks filed earlier are included too.
 */
type Filing = {
  period: EntryPeriod;
  first: string;
  last: string;
  carryIncompleteTasks: boolean;
};

/**
 * One read of a filing's rows, nested, with unsaved writes laid over them.
 * A child is filed with its root, so the read holds whole trees.
 */
function useEntryTree({ period, first, last, carryIncompleteTasks }: Filing): EntryNode[] {
  const space = useNotebookSpace();
  const query = useQuery(
    space,
    async (tx) => {
      const rows = wholeEntries(
        await tx.query("entries", {
          filter: (q) =>
            carryIncompleteTasks
              ? q.and(q.eq("period", period), q.lte("date", last))
              : q.and(q.eq("period", period), q.gte("date", first), q.lte("date", last)),
        }),
      );
      return rows.sort(compareEntries);
    },
    [space, period, first, last, carryIncompleteTasks],
  );
  // A new filing starts from a loading state; the last rows stay on screen until
  // it reads, and the roots below are picked by filing, so none show out of place.
  const [stored, setStored] = useState(NO_ENTRIES);
  const latest = query.kind === "loading" ? undefined : query.data;
  if (latest !== undefined && latest !== stored) setStored(latest);
  const error = query.kind === "error" ? query.error : undefined;
  useEffect(() => {
    if (error !== undefined) console.error("Failed to read entries", error);
  }, [error]);
  const unsaved = useUnsavedEntries();

  // Once the stored rows are on screen, the unsaved rows standing in for them go.
  useEffect(() => confirmUnsaved(stored), [stored]);

  return useMemo(() => {
    const rows = withUnsaved(stored, unsaved);
    const roots = topLevelEntries(rows).filter(
      (entry) =>
        entry.period === period &&
        entry.date <= last &&
        (entry.date >= first ||
          (carryIncompleteTasks && entry.kind === "task" && entry.status === "incomplete")),
    );
    return nestEntries(rows, roots.toSorted(compareRoots));
  }, [stored, unsaved, period, first, last, carryIncompleteTasks]);
}

/** Daily roots within the visible dates, padded so every date has a row. */
export function useDailyEntryDays(dates: Date[]): EntryDay[] {
  const firstDate = dates[0];
  const lastDate = dates.at(-1);
  const nodes = useEntryTree({
    period: "day",
    first: firstDate ? localDayKey(firstDate) : "",
    last: lastDate ? localDayKey(lastDate) : "",
    carryIncompleteTasks: false,
  });

  return useMemo(() => {
    const rootsByDate = new Map<string, EntryNode[]>();
    for (const node of nodes) {
      const dateRoots = rootsByDate.get(node.date);
      if (dateRoots) dateRoots.push(node);
      else rootsByDate.set(node.date, [node]);
    }

    return dates.map((date) => {
      const key = localDayKey(date);
      return { key, date, entries: rootsByDate.get(key) ?? [] };
    });
  }, [dates, nodes]);
}

/** Selected week roots, including carried incomplete tasks only for the current week. */
export function useWeeklyEntryNodes(weekKey: string, carryIncompleteTasks: boolean): EntryNode[] {
  return useEntryTree({ period: "week", first: weekKey, last: weekKey, carryIncompleteTasks });
}

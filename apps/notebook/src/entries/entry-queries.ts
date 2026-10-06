import { and, eq, gte, isNull, lt, lte, or } from "@tanstack/db";
import { useLiveQuery } from "@tanstack/react-db";
import { localDayKey } from "@studio/utils";
import { useMemo } from "react";
import { entriesCollection } from "./entry-collection.ts";
import { nestEntries } from "./entry-model.ts";
import type { Entry, EntryDay, EntryNode } from "./entry-model.ts";

/** All entries in stable sibling order, used only to materialize the recursive tree. */
function useOrderedEntries(): Entry[] {
  const { data: rows = [] } = useLiveQuery({
    query: (query) =>
      query
        .from({ entry: entriesCollection })
        .orderBy(({ entry }) => entry.sortKey, "asc")
        .orderBy(({ entry }) => entry.id, "asc")
        // Keep the union nested so TanStack's top-level result formatter does not widen it.
        .select(({ entry }) => ({ id: entry.id, value: entry })),
  });
  return useMemo(() => rows.map(({ value }) => value), [rows]);
}

/** Daily root selection belongs to the incremental query; date padding remains presentation logic. */
export function useDailyEntryDays(dates: Date[]): EntryDay[] {
  const firstKey = dates[0] ? localDayKey(dates[0]) : undefined;
  const lastDate = dates.at(-1);
  const lastKey = lastDate ? localDayKey(lastDate) : undefined;
  const entries = useOrderedEntries();
  const { data: rootRows = [] } = useLiveQuery({
    query: (query) => {
      if (!firstKey || !lastKey) return undefined;
      return query
        .from({ entry: entriesCollection })
        .where(({ entry }) =>
          and(
            isNull(entry.parentId),
            eq(entry.period, "day"),
            // ISO calendar dates have the same lexical and chronological order.
            gte(entry.date, firstKey),
            lte(entry.date, lastKey),
          ),
        )
        .orderBy(({ entry }) => entry.date, "asc")
        .orderBy(({ entry }) => entry.sortKey, "asc")
        .orderBy(({ entry }) => entry.id, "asc")
        .select(({ entry }) => ({ id: entry.id, value: entry }));
    },
  });
  const roots = useMemo(() => rootRows.map(({ value }) => value), [rootRows]);

  return useMemo(() => {
    const rootsByDate = new Map<string, EntryNode[]>();
    for (const node of nestEntries(entries, roots)) {
      const dateRoots = rootsByDate.get(node.date);
      if (dateRoots) dateRoots.push(node);
      else rootsByDate.set(node.date, [node]);
    }

    return dates.map((date) => {
      const key = localDayKey(date);
      return { key, date, entries: rootsByDate.get(key) ?? [] };
    });
  }, [dates, entries, roots]);
}

/** Selected week roots, including carried incomplete tasks only for the current week. */
export function useWeeklyEntryNodes(weekKey: string, carryIncompleteTasks: boolean): EntryNode[] {
  const entries = useOrderedEntries();
  const { data: rootRows = [] } = useLiveQuery({
    query: (query) =>
      query
        .from({ entry: entriesCollection })
        .where(({ entry }) =>
          and(
            isNull(entry.parentId),
            eq(entry.period, "week"),
            carryIncompleteTasks
              ? or(
                  eq(entry.date, weekKey),
                  and(
                    lt(entry.date, weekKey),
                    eq(entry.type, "task"),
                    eq(entry.status, "incomplete"),
                  ),
                )
              : eq(entry.date, weekKey),
          ),
        )
        .orderBy(({ entry }) => entry.date, "asc")
        .orderBy(({ entry }) => entry.sortKey, "asc")
        .orderBy(({ entry }) => entry.id, "asc")
        .select(({ entry }) => ({ id: entry.id, value: entry })),
  });
  const roots = useMemo(() => rootRows.map(({ value }) => value), [rootRows]);
  return useMemo(() => nestEntries(entries, roots), [entries, roots]);
}

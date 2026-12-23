import type { DataTarget } from "@byearlybird/starling-client";
import { createContext, use } from "react";
import { useDatabase, useQuery } from "./client";
import type { CalendarAccountActions } from "./libs/calendar/calendar-account-actions";
import type { NotebookDb } from "./db";
import type { HabitActions } from "./libs/habits/habit-actions";
import { notebookOf } from "./notebooks/all-notebooks";
import type { NotebookRef } from "./notebooks/all-notebooks";
import type { RecapActions } from "./libs/recaps/recap-actions";
import type { EntryActions } from "./libs/entries/entry-actions";

export const NotebookContext = createContext<NotebookRef | null>(null);

function useNotebookRef(): NotebookRef {
  const ref = use(NotebookContext);
  if (!ref) throw new Error("The notebook's data needs App's NotebookContext above it");
  return ref;
}

export const useNotebookTarget = (): DataTarget => useNotebookRef().target;

export function useNotebook(): NotebookDb {
  return useDatabase(notebookOf(useNotebookRef()));
}

type Queries = NotebookDb["query"];

/**
 * `null` in place of the arguments reads nothing. Arguments are compared by what they hold, so a
 * new array of the same values starts nothing over.
 */
export function useNotebookQuery<Name extends keyof Queries>(
  name: Name,
  args: Parameters<Queries[Name]> | null,
): Awaited<ReturnType<Queries[Name]>> | undefined {
  const ref = useNotebookRef();
  // Rest arguments can't be typed per query through the hook's own generics, so they are
  // checked here, against the query named.
  const read = useQuery as (
    database: ReturnType<typeof notebookOf> | null,
    query: Name,
    ...args: unknown[]
  ) => { status: string; data?: Awaited<ReturnType<Queries[Name]>>; error?: unknown };
  const result = read(args === null ? null : notebookOf(ref), name, ...(args ?? []));
  if (result.status === "error") throw result.error;
  return result.data;
}

export const useEntryActions = (): EntryActions => useNotebook().mutate;
export const useHabitActions = (): HabitActions => useNotebook().mutate;
export const useRecapActions = (): RecapActions => useNotebook().mutate;
export const useCalendarAccountActions = (): CalendarAccountActions => useNotebook().mutate;

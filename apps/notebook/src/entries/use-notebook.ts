import type { DataTarget } from "@studio/app/account-data";
import { createContext, use } from "react";
import { useDatabase, useQuery } from "../client";
import type { CalendarAccountActions } from "../calendar/calendar-account-actions";
import type { NotebookDb } from "../db";
import type { HabitActions } from "../habits/habit-actions";
import type { RecapActions } from "../recaps/recap-actions";
import type { EntryActions } from "./entry-actions";

export const NotebookTargetContext = createContext<DataTarget | null>(null);

export function useNotebookTarget(): DataTarget {
  const target = use(NotebookTargetContext);
  if (!target) throw new Error("The notebook's data needs App's NotebookTargetContext above it");
  return target;
}

export function useNotebook(): NotebookDb {
  return useDatabase(["notebook", useNotebookTarget()]);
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
  const target = useNotebookTarget();
  // Rest arguments can't be typed per query through the hook's own generics, so they are
  // checked here, against the query named.
  const read = useQuery as (
    database: ["notebook", DataTarget] | null,
    query: Name,
    ...args: unknown[]
  ) => { status: string; data?: Awaited<ReturnType<Queries[Name]>>; error?: unknown };
  const result = read(args === null ? null : ["notebook", target], name, ...(args ?? []));
  if (result.status === "error") throw result.error;
  return result.data;
}

export const useEntryActions = (): EntryActions => useNotebook().mutate;
export const useHabitActions = (): HabitActions => useNotebook().mutate;
export const useRecapActions = (): RecapActions => useNotebook().mutate;
export const useCalendarAccountActions = (): CalendarAccountActions => useNotebook().mutate;

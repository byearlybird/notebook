import type { DataTarget } from "@studio/app/account-data";
import { createContext, use } from "react";
import { useDatabase, useQuery } from "../client";
import type { CalendarAccountActions } from "../calendar/calendar-account-actions";
import type { NotebookDb } from "../db";
import type { HabitActions } from "../habits/habit-actions";
import type { RecapActions } from "../recaps/recap-actions";
import type { EntryActions } from "./entry-actions";

/**
 * The file the app reads and writes, set by `App` once the session has said which it is: the
 * local one, or the signed-in account's (`accountData` in `@studio/app`).
 */
export const NotebookTargetContext = createContext<DataTarget | null>(null);

export function useNotebookTarget(): DataTarget {
  const target = use(NotebookTargetContext);
  if (!target) throw new Error("The notebook's data needs App's NotebookTargetContext above it");
  return target;
}

/** The database, for its mutators and one-off reads; stable while the file is the same. */
export function useNotebook(): NotebookDb {
  return useDatabase(["notebook", useNotebookTarget()]);
}

type Queries = NotebookDb["query"];

/**
 * A query of the database, run again after every write and sync. Undefined while it loads, and
 * for a `null` in place of its arguments, which reads nothing; a failed read throws to the
 * nearest error boundary. Arguments are compared by what they hold, so a new array or object
 * of the same values starts nothing over.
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

// A database's mutators are its entry, habit and recap writes together; each of these names
// the ones a view takes.
export const useEntryActions = (): EntryActions => useNotebook().mutate;
export const useHabitActions = (): HabitActions => useNotebook().mutate;
export const useRecapActions = (): RecapActions => useNotebook().mutate;
export const useCalendarAccountActions = (): CalendarAccountActions => useNotebook().mutate;

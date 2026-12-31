import { useDatabase, useQuery } from "./client";
import type { CalendarAccountActions } from "./libs/calendar/calendar-account-actions";
import type { NotebookDb } from "./db";
import type { HabitActions } from "./libs/habits/habit-actions";
import type { NotebookID } from "./libs/notebooks/notebook-list";
import { useNotebooks } from "./notebooks/use-notebooks";
import type { RecapActions } from "./libs/recaps/recap-actions";
import type { EntryActions } from "./libs/entries/entry-actions";
import type { EntryWriteActions } from "./libs/entries/entry-writes";
import { useLastRead } from "./shared/use-last-read";

export function useNotebook(): NotebookDb {
  return useDatabase(["notebook", useNotebooks().open.id]);
}

type Queries = NotebookDb["query"];

/**
 * `null` in place of the arguments reads nothing. Arguments are compared by what they hold, so a
 * new array of the same values starts nothing over. Until new arguments are read, it gives the last
 * rows read.
 */
export function useNotebookQuery<Name extends keyof Queries>(
  name: Name,
  args: Parameters<Queries[Name]> | null,
): Awaited<ReturnType<Queries[Name]>> | undefined {
  const { open } = useNotebooks();
  // Rest arguments can't be typed per query through the hook's own generics, so they are
  // checked here, against the query named.
  const read = useQuery as (
    database: readonly ["notebook", NotebookID] | null,
    query: Name,
    ...args: unknown[]
  ) => { status: string; data?: Awaited<ReturnType<Queries[Name]>>; error?: unknown };
  const result = read(args === null ? null : ["notebook", open.id], name, ...(args ?? []));
  const lastRead = useLastRead(result.data);
  if (result.status === "error") throw result.error;
  return args === null ? undefined : lastRead;
}

export const useEntryActions = (): EntryActions => useNotebook().mutate;
export const useEntryWriteActions = (): EntryWriteActions => useNotebook().mutate;
export const useHabitActions = (): HabitActions => useNotebook().mutate;
export const useRecapActions = (): RecapActions => useNotebook().mutate;
export const useCalendarAccountActions = (): CalendarAccountActions => useNotebook().mutate;

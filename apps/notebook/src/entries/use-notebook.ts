import { useClient } from "@byearlybird/starling-react";
import { useMemo } from "react";
import type { NotebookSpace, NotebookClient } from "../db";
import { createHabitActions } from "../habits/habit-actions";
import type { HabitActions } from "../habits/habit-actions";
import { createRecapActions } from "../recaps/recap-actions";
import type { RecapActions } from "../recaps/recap-actions";
import { createEntryActions } from "./entry-actions";
import type { EntryActions } from "./entry-actions";

/** The notebook's data, from the ClientProvider that main.tsx opens. */
export function useNotebookSpace(): NotebookSpace {
  return useClient<NotebookClient>().space;
}

/** Entry writes against the notebook's data; stable for the page's life. */
export function useEntryActions(): EntryActions {
  const space = useNotebookSpace();
  return useMemo(() => createEntryActions(space), [space]);
}

/** Habit writes against the notebook's data; stable for the page's life. */
export function useHabitActions(): HabitActions {
  const space = useNotebookSpace();
  return useMemo(() => createHabitActions(space), [space]);
}

/** Recap writes against the notebook's data; stable for the page's life. */
export function useRecapActions(): RecapActions {
  const space = useNotebookSpace();
  return useMemo(() => createRecapActions(space), [space]);
}

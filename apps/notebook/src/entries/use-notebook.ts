import { useStarling } from "@byearlybird/starling-react";
import { useMemo } from "react";
import type { NotebookSpace, NotebookStarling } from "../db.ts";
import { createHabitActions, type HabitActions } from "../habits/habit-actions.ts";
import { createRecapActions, type RecapActions } from "../recaps/recap-actions.ts";
import { createEntryActions, type EntryActions } from "./entry-actions.ts";

/** The notebook's data, from the StarlingProvider that main.tsx opens. */
export function useNotebookSpace(): NotebookSpace {
  return useStarling<NotebookStarling>().space;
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

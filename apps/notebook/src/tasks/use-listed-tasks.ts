import { useStore } from "@nanostores/react";
import { useLastRead, useLiveQuery } from "@studio/app";
import { $openedTasks } from "./opened-tasks";
import type { EntryID } from "../entries/entry-schema";
import { readListedTasks } from "./task-queries";
import type { ListedTask } from "./task-queries";
import { useNotebookSpace } from "../entries/use-notebook";

/**
 * The listed tasks, kept current. keptIds holds tasks ticked off on screen, so
 * one stays where it was rather than vanishing under the pointer. Until the
 * first live read lands, the list `openTab` read as Tasks opened; undefined
 * if there is none.
 */
export function useListedTasks(keptIds: readonly EntryID[]): ListedTask[] | undefined {
  const latest = useLiveQuery(useNotebookSpace(), (tx) => readListedTasks(tx, keptIds), [keptIds]);
  const opened = useStore($openedTasks);
  // A new keptIds starts the read over; the last list stays on screen until it lands.
  return useLastRead(latest) ?? opened;
}

import { useLastRead, useLiveQuery } from "@studio/app";
import type { EntryID } from "@studio/notebook-core/entries/entry-schema";
import { readListedTasks } from "@studio/notebook-core/tasks/task-queries";
import type { ListedTask } from "@studio/notebook-core/tasks/task-queries";
import { useNotebookSpace } from "../entries/use-notebook";

/**
 * The listed tasks, kept current. keptIds holds tasks ticked off on screen, so
 * one stays where it was rather than vanishing under the pointer. Undefined
 * until the first read.
 */
export function useListedTasks(keptIds: readonly EntryID[]): ListedTask[] | undefined {
  const latest = useLiveQuery(useNotebookSpace(), (tx) => readListedTasks(tx, keptIds), [keptIds]);
  // A new keptIds starts the read over; the last list stays on screen until it lands.
  return useLastRead(latest);
}

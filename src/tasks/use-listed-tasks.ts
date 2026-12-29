import { useStore } from "@nanostores/react";
import { $openedTasks } from "./opened-tasks";
import type { EntryID } from "../libs/entries/entry-schema";
import type { ListedTask } from "../libs/entries/task-queries";
import { useNotebookQuery } from "../use-notebook";

export function useListedTasks(keptIds: readonly EntryID[]): ListedTask[] | undefined {
  const listed = useNotebookQuery("listedTasks", [keptIds]);
  const opened = useStore($openedTasks);
  return listed ?? opened;
}

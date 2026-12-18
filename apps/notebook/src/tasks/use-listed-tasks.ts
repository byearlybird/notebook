import { useStore } from "@nanostores/react";
import { useLastRead } from "@studio/app";
import { $openedTasks } from "./opened-tasks";
import type { EntryID } from "../entries/entry-schema";
import type { ListedTask } from "./task-queries";
import { useNotebookQuery } from "../entries/use-notebook";

export function useListedTasks(keptIds: readonly EntryID[]): ListedTask[] | undefined {
  const latest = useNotebookQuery("listedTasks", [keptIds]);
  const opened = useStore($openedTasks);
  return useLastRead(latest) ?? opened;
}

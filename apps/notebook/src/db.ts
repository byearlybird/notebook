import { openClient, sqliteStorage } from "@byearlybird/starling-client";
import { collections } from "@studio/notebook-core/db";
import type { NotebookClient } from "@studio/notebook-core/db";
import type { AppIdentity } from "@studio/app";

export const NOTEBOOK_APP: AppIdentity = { name: "Notebook", data: "notes" };

/** Opens the notebook's local data, which syncs once the user signs in and unlocks it. */
export function openNotebook(): Promise<NotebookClient> {
  return openClient({
    name: "notebook",
    collections,
    // 2 dropped moods: a client on 1 could keep writing them.
    epoch: 2,
    storage: sqliteStorage({ name: "notebook" }),
  });
}

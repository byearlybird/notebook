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
    // A new file since sync moved to the record store, so devices start empty; the log-era
    // `notebook.sqlite3` is left as it was (docs/decisions/record-store.md).
    storage: sqliteStorage({ name: "notebook-records" }),
  });
}

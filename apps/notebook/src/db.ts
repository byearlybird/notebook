import { collection, openClient, sqliteStorage } from "@byearlybird/starling-client";
import type { Client, Space } from "@byearlybird/starling-client";
import type { AppIdentity } from "@studio/app";
import { calendarSchema } from "./calendar/calendar-schema";
import { entrySchema } from "./entries/entry-schema";
import { habitCompletionSchema, habitSchema } from "./habits/habit-schema";
import { recapSchema } from "./recaps/recap-schema";

/** The notebook's collections. Records are stored whole, keyed by their client-generated id. */
export const collections = {
  entries: collection({ schema: entrySchema, key: "id" }),
  habits: collection({ schema: habitSchema, key: "id" }),
  habitCompletions: collection({ schema: habitCompletionSchema, key: "id" }),
  recaps: collection({ schema: recapSchema, key: "id" }),
  calendars: collection({ schema: calendarSchema, key: "id" }),
};

export type NotebookSpace = Space<typeof collections>;
export type NotebookClient = Client<typeof collections>;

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

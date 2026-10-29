import { collection, openClient, s, sqliteStorage } from "@byearlybird/starling-client";
import type { Infer, Space, Client } from "@byearlybird/starling-client";
import type { AppIdentity } from "@studio/app";
import { entrySchema } from "./entries/entry-schema";
import { habitCompletionSchema, habitSchema } from "./habits/habit-schema";
import { recapSchema } from "./recaps/recap-schema";

/**
 * An entry as stored. Versions before pinning filed entries under a day or a
 * week in `period`; only `pinWeekEntries` reads it, to turn week entries into
 * pinned ones, and newer rows don't have it.
 */
const stored = { period: s.optional(s.enum(["day", "week"])) };
const { variants } = entrySchema;
const storedEntrySchema = s.union("kind", {
  note: s.object({ ...variants.note.fields, ...stored }),
  task: s.object({ ...variants.task.fields, ...stored }),
  mood: s.object({ ...variants.mood.fields, ...stored }),
});
export type StoredEntry = Infer<typeof storedEntrySchema>;

/** The notebook's collections. Records are stored whole, keyed by their client-generated id. */
export const collections = {
  entries: collection({ schema: storedEntrySchema, key: "id" }),
  habits: collection({ schema: habitSchema, key: "id" }),
  habitCompletions: collection({ schema: habitCompletionSchema, key: "id" }),
  recaps: collection({ schema: recapSchema, key: "id" }),
};

export type NotebookSpace = Space<typeof collections>;
export type NotebookClient = Client<typeof collections>;

export const NOTEBOOK_APP: AppIdentity = { name: "Notebook", data: "notes" };

/** Opens the notebook's local data, which syncs once the user signs in and unlocks it. */
export function openNotebook(): Promise<NotebookClient> {
  return openClient({
    name: "notebook",
    collections,
    storage: sqliteStorage({ name: "notebook" }),
  });
}

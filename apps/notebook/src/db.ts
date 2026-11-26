import { collection, openClient, s } from "@byearlybird/starling-client";
import type { Client, Space } from "@byearlybird/starling-client";
import type { AppIdentity } from "@studio/app";
import { platform } from "#platform";
import { entrySchema } from "./entries/entry-schema";
import { habitCompletionSchema, habitSchema } from "./habits/habit-schema";
import { recapSchema } from "./recaps/recap-schema";

/** The notebook's collections. Records are stored whole, keyed by their client-generated id. */
export const collections = {
  entries: collection({ schema: entrySchema, key: "id" }),
  habits: collection({ schema: habitSchema, key: "id" }),
  habitCompletions: collection({ schema: habitCompletionSchema, key: "id" }),
  recaps: collection({ schema: recapSchema, key: "id" }),
  /**
   * Retired: the iCal links calendars used to be (docs/decisions/calendars.md).
   * Nothing reads them, but each holds a link that reads its calendar, so it
   * stays defined for `deleteAllData` to remove.
   */
  calendars: collection({ schema: s.object({ id: s.string() }), key: "id" }),
};

export type NotebookSpace = Space<typeof collections>;
export type NotebookClient = Client<typeof collections>;

export const NOTEBOOK_APP: AppIdentity = { name: "Notebook", data: "notes" };

/** Opens the notebook's local data, which syncs once the user signs in and unlocks it. */
export function openNotebook(): Promise<NotebookClient> {
  return openClient({
    name: "notebook",
    collections,
    storage: platform.storage,
    server: { url: platform.server.url, fetch: asNotebook },
  });
}

/** One server serves every app, so each request names the notebook. */
const asNotebook: typeof fetch = (input, init) => {
  const headers = new Headers(init?.headers);
  headers.set("earlybird-app", "notebook");
  return platform.server.fetch(input, { ...init, headers });
};

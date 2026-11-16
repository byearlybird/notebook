import { collection, openClient, s, tauriStorage } from "@byearlybird/starling-client";
import type { Client, Space } from "@byearlybird/starling-client";
import type { AppIdentity } from "@studio/app";
import { invoke } from "@tauri-apps/api/core";
import { fetch as shellFetch } from "@tauri-apps/plugin-http";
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

/** Where earlybird-sync (apps/sync), which signs in and syncs, is: `pnpm dev:sync` in development. */
const SERVER_URL = import.meta.env.DEV
  ? "http://localhost:8788/api/"
  : "https://sync.byearlybird.com/api/";

/** Tauri's fetch, naming the notebook to earlybird-sync, which serves every app. */
const syncFetch: typeof fetch = (input, init) => {
  const headers = new Headers(init?.headers);
  headers.set("earlybird-app", "notebook");
  return shellFetch(input, { ...init, headers });
};

export const NOTEBOOK_APP: AppIdentity = { name: "Notebook", data: "notes" };

/** Opens the notebook's local data, which syncs once the user signs in and unlocks it. */
export function openNotebook(): Promise<NotebookClient> {
  return openClient({
    name: "notebook",
    collections,
    // `notebook-records.sqlite3` in the app's data directory (docs/decisions/tauri-apps.md).
    storage: tauriStorage({ name: "notebook-records", invoke }),
    // Tauri's fetch runs in Rust: the webview's own would be a cross-origin request, which
    // WebKit sends without the session cookie (docs/decisions/tauri-apps.md).
    server: { url: SERVER_URL, fetch: syncFetch },
  });
}

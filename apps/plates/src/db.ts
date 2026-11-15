import { collection, openClient, tauriStorage } from "@byearlybird/starling-client";
import type { Client, ReadTransaction, Space, Transaction } from "@byearlybird/starling-client";
import { useClient } from "@byearlybird/starling-react";
import type { AppIdentity } from "@studio/app";
import { invoke } from "@tauri-apps/api/core";
import { fetch as shellFetch } from "@tauri-apps/plugin-http";
import { mealSchema } from "./meals/meal-schema";

// Where earlybird-sync (apps/sync), which signs in and syncs, is: `pnpm dev:sync` in development.
const SERVER_URL = import.meta.env.DEV
  ? "http://localhost:8788/api/"
  : "https://sync.byearlybird.com/api/";

/** Tauri's fetch, naming Plates to earlybird-sync, which serves every app. */
const syncFetch: typeof fetch = (input, init) => {
  const headers = new Headers(init?.headers);
  headers.set("earlybird-app", "plates");
  return shellFetch(input, { ...init, headers });
};

const collections = {
  meals: collection({ schema: mealSchema, key: "id" }),
};

type PlatesSpace = Space<typeof collections>;
type PlatesClient = Client<typeof collections>;
type ReadTx = ReadTransaction<typeof collections>;
type WriteTx = Transaction<typeof collections>;

const PLATES_APP: AppIdentity = { name: "Plates", data: "meals" };

/** Opens the data on this device; it syncs once the user signs in and unlocks it in Settings. */
function openPlates(): Promise<PlatesClient> {
  return openClient({
    name: "plates",
    collections,
    // `plates-records.sqlite3` in the app's data directory (docs/decisions/tauri-apps.md).
    storage: tauriStorage({ name: "plates-records", invoke }),
    // Tauri's fetch runs in Rust: the webview's own would be a cross-origin request, which
    // WebKit sends without the session cookie (docs/decisions/tauri-apps.md).
    server: { url: SERVER_URL, fetch: syncFetch },
  });
}

/** The data opened in main.tsx */
function usePlatesSpace(): PlatesSpace {
  return useClient<PlatesClient>().space;
}

export { collections, openPlates, PLATES_APP, usePlatesSpace };
export type { PlatesSpace, ReadTx, WriteTx };

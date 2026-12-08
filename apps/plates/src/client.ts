import { createHooks } from "@starlingdb/react";
import { createClient } from "@starlingdb/worker";
import { deviceName, openAccount, openOptions, syncFetch } from "@studio/app/account-client";
import { accountData } from "@studio/app/account-data";
import type { DataTarget } from "@studio/app/account-data";
import { fetch as shellFetch } from "@tauri-apps/plugin-http";
import { databases } from "./db";

// What Plates opens once, for the page's life: its database's client, and the Starling session
// that signs in and says when the database syncs (docs/decisions/plates-starlingdb.md).

// Where earlybird-sync (apps/sync), which signs in and syncs, is: `pnpm dev:sync` in development.
const SERVER_URL = import.meta.env.DEV
  ? "http://localhost:8788/api/"
  : "https://sync.byearlybird.com/api/";

/**
 * Tauri's fetch, naming Plates to earlybird-sync, which serves every app. It runs in Rust: the
 * webview's own would be a cross-origin request, which WebKit sends without the session cookie
 * (docs/decisions/tauri-apps.md).
 */
const appFetch: typeof fetch = (input, init) => {
  const headers = new Headers(init?.headers);
  headers.set("earlybird-app", "plates");
  return shellFetch(input, { ...init, headers });
};

const sync = syncFetch(appFetch);

/**
 * The meals, in a file in the webview's origin private file system, which StarlingDB reads and
 * writes in a worker (`db.worker.ts`).
 */
const client = createClient(databases, {
  // Written out here because Vite finds a worker only by this form.
  worker: () => new Worker(new URL("./db.worker.ts", import.meta.url), { type: "module" }),
  device: deviceName("plates"),
  // Sync requests go from the worker to the page, which has Tauri's fetch and its cookie.
  fetch: sync.fetch,
  open: { plates: (target: DataTarget) => openOptions("plates", target, SERVER_URL) },
});

export const data = accountData({
  name: "plates",
  open: (target) => client.open("plates", target),
  isEmpty: async (db) => (await db.query.meals()).length === 0,
  copy: async (from, to) => void (await to.mutate.importMeals(await from.query.meals())),
  storage: localStorage,
  reload: () => window.location.reload(),
  onSessionRefused: sync.onSessionRefused,
});

/** The session and the database's sync, for the account views. */
export const account = openAccount({
  name: "plates",
  data,
  client,
  server: { url: SERVER_URL, fetch: appFetch },
});

export const { useDatabase, useQuery } = createHooks(client);

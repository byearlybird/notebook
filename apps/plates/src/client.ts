import { createHooks } from "@starlingdb/react";
import { createClient } from "@starlingdb/worker";
import { deviceName, openAccount, openOptions, syncFetch } from "@studio/app/account-client";
import { accountData } from "@studio/app/account-data";
import type { DataTarget } from "@studio/app/account-data";
import { databases } from "./db";

// What Plates opens once, for the page's life: its database's client, and the Starling session
// that signs in and says when the database syncs (docs/decisions/plates-starlingdb.md).

/**
 * earlybird-sync's routes (apps/sync), on the page's own origin: the Worker that serves the page
 * hands `/api/` to it (worker/index.ts), and `pnpm dev:sync` answers there in development.
 */
const SERVER_URL = new URL("/api/", window.location.origin).href;

/** One server serves every app, so each request names Plates. */
const appFetch: typeof fetch = (input, init) => {
  const headers = new Headers(init?.headers);
  headers.set("earlybird-app", "plates");
  return fetch(input, { ...init, headers });
};

const sync = syncFetch(appFetch);

/**
 * The meals, in a file in the page's origin private file system, which StarlingDB reads and
 * writes in a worker (`db.worker.ts`).
 */
const client = createClient(databases, {
  // Written out here because Vite finds a worker only by this form.
  worker: () => new Worker(new URL("./db.worker.ts", import.meta.url), { type: "module" }),
  device: deviceName("plates"),
  // Sync requests go from the worker to the page, which is where a refused session is heard of.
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

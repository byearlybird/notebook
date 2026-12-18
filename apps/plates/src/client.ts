import { parseDatabaseID } from "@byearlybird/starling-protocol/ids";
import { createHooks } from "@starlingdb/react";
import { createClient } from "@starlingdb/worker";
import { deviceName, openAccount, openOptions, syncFetch } from "@studio/app/account-client";
import { accountData } from "@studio/app/account-data";
import { orThrow } from "@studio/utils";
import type { DataTarget } from "@studio/app/account-data";
import { databases } from "./db";

/**
 * The Worker that serves the page hands this path to earlybird-sync (worker/index.ts); `pnpm
 * dev:sync` answers it in development.
 */
const SERVER_URL = new URL("/api/", window.location.origin).href;

const appFetch: typeof fetch = (input, init) => {
  const headers = new Headers(init?.headers);
  headers.set("earlybird-app", "plates");
  return fetch(input, { ...init, headers });
};

const sync = syncFetch(appFetch);

const PLATES_DATABASE = orThrow(parseDatabaseID("plates"), "Plates' database ID");

const client = createClient(databases, {
  // Written out here because Vite finds a worker only by this form.
  worker: () => new Worker(new URL("./db.worker.ts", import.meta.url), { type: "module" }),
  device: deviceName("plates"),
  // Sync requests go from the worker to the page, which is where a refused session is heard of.
  fetch: sync.fetch,
  open: {
    plates: (target: DataTarget) => openOptions("plates", target, SERVER_URL, PLATES_DATABASE),
  },
});

export const data = accountData({
  name: "plates",
  open: (target) => client.open("plates", target),
  isEmpty: async (db) => (await db.query.meals()).length === 0,
  copy: async (from, to) => to.mutate.addMissing(await from.query.meals()),
  storage: localStorage,
  reload: () => window.location.reload(),
  onSessionRefused: sync.onSessionRefused,
});

export const account = openAccount({
  name: "plates",
  data,
  client,
  server: { url: SERVER_URL, fetch: appFetch },
});

export const { useDatabase, useQuery } = createHooks(client);

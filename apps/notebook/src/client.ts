import { createHooks } from "@starlingdb/react";
import { createClient } from "@starlingdb/worker";
import { deviceName, openAccount, openOptions, syncFetch } from "@studio/app/account-client";
import { accountData } from "@studio/app/account-data";
import type { DataTarget } from "@studio/app/account-data";
import { databases, joining } from "./db";
import type { NotebookHandle } from "./db";

// What the notebook opens once, for the page's life: its database's client, and the Starling
// session that signs in and says when the database syncs (docs/decisions/notebook-starlingdb.md).

/**
 * earlybird-sync's routes (apps/sync), on the page's own origin: the Worker that serves the page
 * hands `/api/` to it (worker/index.ts), and `pnpm dev:sync` answers there in development.
 */
const SERVER_URL = new URL("/api/", window.location.origin).href;

/** One server serves every app, so each request names the notebook. */
const asNotebook: typeof fetch = (input, init) => {
  const headers = new Headers(init?.headers);
  headers.set("earlybird-app", "notebook");
  return fetch(input, { ...init, headers });
};

const sync = syncFetch(asNotebook);

/** earlybird-sync as the notebook reaches it, for its own routes, such as `/api/caldav`. */
export const notebookServer = { url: SERVER_URL, fetch: asNotebook };

/**
 * The notebook's records, in a file in the page's origin private file system, which StarlingDB
 * reads and writes in a worker (`db.worker.ts`).
 */
const client = createClient(databases, {
  // Written out here because Vite finds a worker only by this form.
  worker: () => new Worker(new URL("./db.worker.ts", import.meta.url), { type: "module" }),
  device: deviceName("notebook"),
  // Sync requests go from the worker to the page, which is where a refused session is heard of.
  fetch: sync.fetch,
  open: {
    notebook: (target: DataTarget) => openOptions("notebook", target, SERVER_URL),
  },
});

export const data = accountData<NotebookHandle>({
  name: "notebook",
  open: (target) => client.open("notebook", target),
  isEmpty: joining.isEmpty,
  copy: joining.copy,
  storage: localStorage,
  reload: () => window.location.reload(),
  onSessionRefused: sync.onSessionRefused,
});

/** The session and the database's sync, for the account views. */
export const account = openAccount({
  name: "notebook",
  data,
  client,
  server: notebookServer,
});

/**
 * Starts opening the file the app shows, for `main.tsx` to call before the first render: the
 * worker and the file take a while, which need not wait for a screen to ask. The file stays
 * open for the page's life, and a screen that opens it gets the same one.
 */
export function openAtLaunch(): void {
  if (data.target) {
    client.open("notebook", data.target);
    return;
  }
  // With an account, the file is known once the session has started.
  const stop = data.subscribe(() => {
    if (!data.target) return;
    stop();
    client.open("notebook", data.target);
  });
}

export const { useDatabase, useQuery } = createHooks(client);

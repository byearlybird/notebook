import { createHooks } from "@starlingdb/react";
import { createClient } from "@starlingdb/worker";
import { deviceName, openAccount, openOptions, syncFetch } from "@studio/app/account-client";
import { accountData } from "@studio/app/account-data";
import type { DataTarget } from "@studio/app/account-data";
import { databases, joining } from "./db";
import type { NotebookHandle } from "./db";

/**
 * The Worker that serves the page hands this path to earlybird-sync (worker/index.ts); `pnpm
 * dev:sync` answers it in development.
 */
const SERVER_URL = new URL("/api/", window.location.origin).href;

const asNotebook: typeof fetch = (input, init) => {
  const headers = new Headers(init?.headers);
  headers.set("earlybird-app", "notebook");
  return fetch(input, { ...init, headers });
};

const sync = syncFetch(asNotebook);

export const notebookServer = { url: SERVER_URL, fetch: asNotebook };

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

export const account = openAccount({
  name: "notebook",
  data,
  client,
  server: notebookServer,
});

export function openAtLaunch(): void {
  if (data.target) {
    client.open("notebook", data.target);
    return;
  }
  const stop = data.subscribe(() => {
    if (!data.target) return;
    stop();
    client.open("notebook", data.target);
  });
}

export const { useDatabase, useQuery } = createHooks(client);

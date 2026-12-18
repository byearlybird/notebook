import { createHooks } from "@starlingdb/react";
import { createClient } from "@starlingdb/worker";
import { deviceName, openAccount, openOptions, syncFetch } from "@studio/app/account-client";
import { accountData } from "@studio/app/account-data";
import type { DataTarget } from "@studio/app/account-data";
import { databases } from "./db";
import { openAllNotebooks } from "./notebooks/all-notebooks";
import type { AllNotebooks, NotebookOpeners, NotebookRef } from "./notebooks/all-notebooks";
import { FIRST_NOTEBOOK, HOME_DATABASE } from "./notebooks/notebook-list";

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
    // The list changes rarely, so it syncs when the page asks (useHomeSync), not every few seconds.
    home: (target: DataTarget) =>
      openOptions("notebook-home", target, SERVER_URL, HOME_DATABASE, "on-demand"),
    // The first notebook keeps the file the only notebook had, so its records stay on the device
    // and fill its database on the server again.
    notebook: ({ target, notebookID }: NotebookRef) =>
      openOptions(
        notebookID === FIRST_NOTEBOOK ? "notebook" : `notebook-${notebookID}`,
        target,
        SERVER_URL,
        notebookID,
      ),
  },
});

export const openers: NotebookOpeners = {
  home: (target) => client.open("home", target),
  notebook: (ref) => client.open("notebook", ref),
};

export const data = accountData<AllNotebooks>({
  name: "notebook",
  open: (target) => openAllNotebooks(openers, target),
  isEmpty: (all) => all.isEmpty(),
  copy: (from, to) => from.copyInto(to),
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

/**
 * Starts opening Home before React mounts. Not the notebook last open: until Home says it is still
 * listed, opening it could sync a notebook deleted since, or one of another account, into the space.
 */
export function openAtLaunch(): void {
  const open = (target: DataTarget) => void client.open("home", target);
  if (data.target) {
    open(data.target);
    return;
  }
  const stop = data.subscribe(() => {
    if (!data.target) return;
    stop();
    open(data.target);
  });
}

export const { useDatabase, useQuery } = createHooks(client);

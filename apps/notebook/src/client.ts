import { connect } from "@byearlybird/starling-client";
import type { DataTarget } from "@byearlybird/starling-client";
import { createHooks } from "@starlingdb/react";
import { createClient } from "@starlingdb/worker";
import { accountSync } from "@studio/app";
import type { Account } from "@studio/app";
import { databases } from "./db";
import { openAllNotebooks } from "./notebooks/all-notebooks";
import type { AllNotebooks, NotebookOpeners, NotebookRef } from "./notebooks/all-notebooks";
import { FIRST_NOTEBOOK, HOME_DATABASE } from "./notebooks/notebook-list";

const asNotebook: typeof fetch = (input, init) => {
  const headers = new Headers(init?.headers);
  headers.set("earlybird-app", "notebook");
  return fetch(input, { ...init, headers });
};

/**
 * The Worker that serves the page answers this path (worker/index.ts), handing all but its own
 * route to earlybird-sync; `pnpm dev:sync` answers it in development.
 */
export const notebookServer = {
  url: new URL("/api/", window.location.origin).href,
  fetch: asNotebook,
};

const starling = connect({
  name: "notebook",
  server: notebookServer,
  // Not `notebook:keys`, where a device may still hold a key without the secret StarlingDB takes.
  names: { keys: "notebook:account-key" },
});

const client = createClient(databases, {
  // Written out here because Vite finds a worker only by this form.
  worker: () => new Worker(new URL("./db.worker.ts", import.meta.url), { type: "module" }),
  device: starling.device,
  fetch: starling.fetch,
  open: {
    // The list changes rarely, so it syncs when the page asks (useHomeSync), not every few seconds.
    home: (target: DataTarget) =>
      starling.openOptions(target, {
        file: "notebook-home",
        database: HOME_DATABASE,
        syncs: "on-demand",
      }),
    // The first notebook keeps the file the only notebook had, so its records stay on the device
    // and fill its database on the server again.
    notebook: ({ target, notebookID }: NotebookRef) =>
      starling.openOptions(target, {
        file: notebookID === FIRST_NOTEBOOK ? "notebook" : `notebook-${notebookID}`,
        database: notebookID,
      }),
  },
});

export const openers: NotebookOpeners = {
  home: (target) => client.open("home", target),
  notebook: (ref) => client.open("notebook", ref),
};

export const account: Account = {
  session: starling.openAccount<AllNotebooks>({
    open: (target) => openAllNotebooks(openers, target),
    isEmpty: (all) => all.isEmpty(),
    copy: (from, to) => from.copyInto(to),
  }),
  sync: accountSync(client),
};

/**
 * Starts opening Home before React mounts. Not the notebook last open: until Home says it is still
 * listed, opening it could sync a notebook deleted since, or one of another account, into the space.
 */
export function openAtLaunch(): void {
  const { session } = account;
  const open = (target: DataTarget) => void client.open("home", target);
  if (session.target) {
    open(session.target);
    return;
  }
  const stop = session.subscribe(() => {
    if (!session.target) return;
    stop();
    open(session.target);
  });
}

export const { useDatabase, useQuery } = createHooks(client);

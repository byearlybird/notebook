import { connect } from "@byearlybird/starling-client";
import type { DataTarget, SyncedFile } from "@byearlybird/starling-client";
import { createHooks } from "@starlingdb/react";
import { createClient } from "@starlingdb/worker";
import type { OpenOptions } from "@starlingdb/worker";
import { accountSync } from "@studio/app";
import type { Account } from "@studio/app";
import { API_PATH } from "@studio/contract";
import { databases } from "./db";
import type { FieldKeyMessage } from "./db.worker";
import { homeOf, notebookOf, openAllNotebooks } from "./notebooks/all-notebooks";
import type { AllNotebooks, NotebookOpeners, NotebookRef } from "./notebooks/all-notebooks";
import { FIRST_NOTEBOOK, HOME_DATABASE } from "./notebooks/notebook-list";

/**
 * The Worker that serves the page answers this path (worker/index.ts), handing all but its own
 * route to earlybird-sync; `pnpm dev:api` answers it in development.
 */
export const notebookServer = {
  url: new URL(API_PATH, window.location.origin).href,
  // Wrapped, as the browser's own refuses to run as another object's method.
  fetch: ((input, init) => fetch(input, init)) satisfies typeof fetch,
};

const starling = connect({
  name: "notebook",
  server: notebookServer,
  // Not `notebook:keys`, where a device may still hold a key from before the account's secret.
  names: { keys: "notebook:account-key" },
});

// Written out here because Vite finds a worker only by this form.
const worker = new Worker(new URL("./db.worker.ts", import.meta.url), { type: "module" });

let sentKey: Uint8Array | undefined;

/**
 * Sends the key an account's file needs ahead of opening it, as the worker takes messages in order.
 * Every way to open a file comes through its opener, the hooks' own included.
 */
function openOptions(target: DataTarget, file: SyncedFile): OpenOptions {
  if (target.kind !== "local" && target.fieldKey !== sentKey) {
    sentKey = target.fieldKey;
    worker.postMessage({ type: "field-key", key: sentKey } satisfies FieldKeyMessage);
  }
  return starling.openOptions(target, file);
}

// The list changes rarely, so it syncs when the page asks (useHomeSync), not every few seconds.
const openHome = (target: DataTarget) =>
  openOptions(target, {
    file: "notebook-home",
    database: HOME_DATABASE,
    syncs: "on-demand",
  });
// The first notebook keeps the file the only notebook had, so a signed-out device still finds it.
const openNotebook = ({ target, notebookID }: NotebookRef) =>
  openOptions(target, {
    file: notebookID === FIRST_NOTEBOOK ? "notebook" : `notebook-${notebookID}`,
    database: notebookID,
  });

const client = createClient(databases, {
  worker: () => worker,
  device: starling.device,
  fetch: starling.fetch,
  open: {
    home: openHome,
    notebook: openNotebook,
    accountHome: openHome,
    accountNotebook: openNotebook,
  },
});

export const openers: NotebookOpeners = {
  home: (target) => client.open(...homeOf(target)),
  notebook: (ref) => client.open(...notebookOf(ref)),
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
  const open = (target: DataTarget) => void openers.home(target);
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

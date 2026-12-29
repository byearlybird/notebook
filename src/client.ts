import { createAccount } from "@byearlybird/starling-client";
import type { DataTarget } from "@byearlybird/starling-client";
import { createHooks } from "@byearlybird/starling-client/react";
import { createClient } from "@byearlybird/starling-client/worker";
import { watchSyncFailing } from "./account/sync-failing";
import { API_PATH } from "./api-contract";
import { databases } from "./db";
import { openAllNotebooks } from "./notebooks/all-notebooks";
import type { AllNotebooks, NotebookOpeners, NotebookRef } from "./notebooks/all-notebooks";
import { HOME_DATABASE } from "./notebooks/notebook-list";
import { DEV_STARLING_URL, STARLING_URL } from "./starling-url";

const starling = createAccount<AllNotebooks>({
  // Every user's field key is made from this name, so it can't change.
  app: "notebook",
  url: process.env.NODE_ENV === "production" ? STARLING_URL : DEV_STARLING_URL,
  open: (target) => openAllNotebooks(openers, target),
  join: (local, joined) => local.copyInto(joined),
});

export const { account } = starling;

/** The server that serves the page answers this path (server/index.ts), as `dev.ts` does. */
export const notebookServer = {
  url: new URL(API_PATH, window.location.origin).href,
  // Wrapped, as the browser's own refuses to run as another object's method.
  fetch: ((input, init) => fetch(input, init)) satisfies typeof fetch,
  /** Read for each request, as the token changes when the user signs in again. */
  readToken: () => (account.session.kind === "signed-in" ? account.session.token : null),
};

// The names end in `-v2` because devices hold signed-out notes in files of these names.

const openHome = (target: DataTarget) =>
  starling.openOptions(target, {
    file: "notebook-home-v2",
    database: HOME_DATABASE,
  });
const openNotebook = ({ target, notebookID }: NotebookRef) =>
  starling.openOptions(target, {
    file: `notebook-${notebookID}-v2`,
    database: notebookID,
  });

const client = createClient(databases, {
  // Bundled from db.worker.ts (bundle-workers.ts)
  worker: () => new Worker("/workers/db.worker.js", { type: "module" }),
  fetch: starling.fetch,
  open: { home: openHome, notebook: openNotebook },
});

export const openers: NotebookOpeners = {
  home: (target) => client.open("home", target),
  notebook: (ref) => client.open("notebook", ref),
};

export const $isSyncFailing = watchSyncFailing(client);

/**
 * Starts opening Home before React mounts. Not the notebook last open: until Home says it is still
 * listed, opening it could sync a notebook deleted since into the account.
 */
export function openAtLaunch(): void {
  openers.home(account.session.target);
}

export const { useDatabase, useQuery } = createHooks(client);

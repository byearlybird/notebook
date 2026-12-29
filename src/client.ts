import { createStarlingClient } from "@byearlybird/starling-client";
import { createStarlingHooks } from "@byearlybird/starling-client/react";
import { watchSyncFailing } from "./account/sync-failing";
import { API_PATH } from "./api-contract";
import { databases } from "./db";
import type { NotebookID } from "./notebooks/notebook-list";
import { DEV_STARLING_URL, STARLING_URL } from "./starling-url";

const starling = createStarlingClient(databases, {
  url: process.env.NODE_ENV === "production" ? STARLING_URL : DEV_STARLING_URL,
  // Bundled from db.worker.ts (worker-entrypoints.ts)
  worker: () => new Worker("/workers/db.worker.js", { type: "module" }),
  open: {
    home: () => "home",
    notebook: (id: NotebookID) => id,
  },
});

export const { account, client } = starling;

/** The server that serves the page answers this path (server/index.ts), as `dev.ts` does. */
export const notebookServer = {
  url: new URL(API_PATH, window.location.origin).href,
  // Wrapped, as the browser's own refuses to run as another object's method.
  fetch: ((input, init) => fetch(input, init)) satisfies typeof fetch,
  /** Read for each request, as the token changes when the user signs in again. */
  readToken: () => (account.session.kind === "signed-in" ? account.session.token : null),
};

export const $isSyncFailing = watchSyncFailing(client);

/**
 * Starts opening Home before React mounts. Not the notebook last open: until Home says it is still
 * listed, opening it could sync a notebook deleted since into the account.
 */
export function openAtLaunch(): void {
  client.open("home");
}

export const { useDatabase, useQuery, useSession } = createStarlingHooks(starling);

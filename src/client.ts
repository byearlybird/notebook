import { createStarlingClient } from "@byearlybird/starling-client";
import { createStarlingHooks } from "@byearlybird/starling-client/react";
import { watchSyncFailing } from "./account/sync-failing";
import { databases } from "./db";
import type { HomeHandle, NotebookID } from "./libs/notebooks/notebook-list";
import { DEV_STARLING_URL } from "./starling-url";

const starling = createStarlingClient(databases, {
  // Only build.ts puts STARLING_URL in the page
  url: (process.env.NODE_ENV === "production" && process.env.STARLING_URL) || DEV_STARLING_URL,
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
  url: new URL("/api/", window.location.origin).href,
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
  void removeDeletedNotebooks(client.open("home"));
}

/**
 * A notebook is deleted from Home alone, which works offline and cannot half fail. Each device then
 * removes its file here, at its next launch. The server keeps its database until the account is
 * deleted.
 *
 * Only at launch: Home is asked before the page lists its notebooks, so none of these can be on
 * screen. Removing the file of one that is would close the database the page reads.
 */
async function removeDeletedNotebooks(home: HomeHandle): Promise<void> {
  try {
    const deleted = await home.query.deletedNotebooks();
    await Promise.all(deleted.map((id) => client.remove("notebook", id)));
  } catch (error) {
    console.error("Couldn't remove deleted notebooks' files", error);
  }
}

export const { useDatabase, useQuery, useSession } = createStarlingHooks(starling);

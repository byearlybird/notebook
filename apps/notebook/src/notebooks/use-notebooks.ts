import { newDatabaseID } from "@byearlybird/starling-protocol/ids";
import type { DataTarget } from "@byearlybird/starling-client";
import { atom } from "nanostores";
import { createContext, use, useEffect } from "react";
import { openers, useDatabase, useQuery } from "../client";
import type { NotebookID, NotebookListing } from "./notebook-list";
import { openNotebook } from "./open-notebook";

export type Notebooks = {
  readonly target: DataTarget;
  readonly listed: readonly NotebookListing[];
  readonly open: NotebookListing;
};

/** The account's notebooks and the one open, for the switcher and Settings. */
export const NotebooksContext = createContext<Notebooks | null>(null);

export function useNotebooks(): Notebooks {
  const notebooks = use(NotebooksContext);
  if (!notebooks) throw new Error("The notebooks' list needs App's NotebooksContext above it");
  return notebooks;
}

export const $newNotebookOpen = atom(false);
export const $manageNotebooksOpen = atom(false);

/**
 * A notebook is deleted from Home alone, which works offline and cannot half fail. Every device
 * that hears of it then destroys its file there. The server keeps its database, sealed, until the
 * account's space is deleted (docs/adr/0010-a-space-holds-several-databases.md).
 *
 * Each is cleaned up once a page load: opening a file that is not here and destroying it costs
 * little. Not while it is shown: destroying closes the handle the page reads, and the list that
 * moves the page off it is a query of its own, which may hear of the deletion a moment later.
 */
const cleanedUp = new Set<string>();

export function useDeletedNotebookCleanup(target: DataTarget, shownID: NotebookID | undefined) {
  const deleted = useQuery(["home", target], "deletedNotebooks").data;
  useEffect(() => {
    for (const notebookID of deleted ?? []) {
      const key = `${target.kind}:${notebookID}`;
      if (notebookID === shownID || cleanedUp.has(key)) continue;
      cleanedUp.add(key);
      openers
        .notebook({ target, notebookID })
        .destroy()
        // Tried again on the next page load.
        .catch((error: unknown) => console.error("Couldn't delete a notebook's file", error));
    }
  }, [deleted, target, shownID]);
}

/**
 * Home does not poll (client.ts), so it hears of notebooks added, renamed or deleted on other
 * devices when it opens and whenever the page comes back: focused, shown again or back online.
 */
export function useHomeSync(target: DataTarget) {
  const home = useDatabase(["home", target]);
  useEffect(() => {
    // A return usually fires focus and visibilitychange together, and a sync asked for while one
    // runs runs again after it, so the second is dropped.
    let syncing = false;
    const sync = () => {
      if (syncing || document.visibilityState !== "visible") return;
      syncing = true;
      home
        .sync()
        // A failed sync shows in the account's sync status, and the next return tries again.
        .catch(() => {})
        .finally(() => (syncing = false));
    };
    window.addEventListener("focus", sync);
    window.addEventListener("online", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      window.removeEventListener("focus", sync);
      window.removeEventListener("online", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [home]);
}

export function useNotebookListActions() {
  const { target, listed, open } = useNotebooks();
  const home = useDatabase(["home", target]);
  return {
    async add(name: string): Promise<void> {
      const id = newDatabaseID();
      await home.mutate.addNotebook(id, name);
      openNotebook(id);
    },
    rename: (id: NotebookID, name: string) => home.mutate.renameNotebook(id, name),
    /** From Home alone: each device's cleanup then deletes its file. */
    async remove(id: NotebookID): Promise<void> {
      await home.mutate.deleteNotebook(id);
      if (open.id !== id) return;
      const next = listed.find((notebook) => notebook.id !== id);
      if (next) openNotebook(next.id);
    },
  };
}

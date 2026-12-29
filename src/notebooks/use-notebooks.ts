import { atom } from "nanostores";
import { createContext, use, useEffect, useMemo, useState } from "react";
import { client, useDatabase, useQuery } from "../client";
import { newNotebookID } from "../libs/notebooks/notebook-list";
import type { NotebookID, NotebookListing } from "../libs/notebooks/notebook-list";
import { findOrCreateStarterID, openNotebook, retireStarterID } from "./open-notebook";

const STARTER_NAME = "Notebook";

export type Notebooks = {
  readonly listed: readonly NotebookListing[];
  readonly open: NotebookListing;
};

export const NotebooksContext = createContext<Notebooks | null>(null);

export function useNotebooks(): Notebooks {
  const notebooks = use(NotebooksContext);
  if (!notebooks) throw new Error("The notebooks' list needs App's NotebooksContext above it");
  return notebooks;
}

export const $newNotebookOpen = atom(false);
export const $manageNotebooksOpen = atom(false);

/**
 * Home's list, or a starter while that's empty. The starter is a notebook like any other, but Home
 * lists it only once it holds something. So signing in never adds a blank one to the account.
 */
export function useListedNotebooks(): readonly NotebookListing[] | undefined {
  const { data: listed, error } = useQuery("home", "notebooks");
  const home = useDatabase("home");
  const [isKnownEmpty, setIsKnownEmpty] = useState(false);
  const [failure, setFailure] = useState<unknown>();

  // A device that has just signed in has yet to hear the account's list.
  const isEmpty = listed?.length === 0;
  useEffect(() => {
    if (!isEmpty) return;
    home
      .sync()
      .catch(() => {}) // Offline, the user can still write.
      .then(() => home.query.notebooks())
      .then((heard) => setIsKnownEmpty(heard.length === 0))
      .catch(setFailure);
  }, [isEmpty, home]);

  const hasStarter = isEmpty && isKnownEmpty;
  const starterList = useMemo(
    () => (hasStarter ? [{ id: findOrCreateStarterID(), name: STARTER_NAME }] : undefined),
    [hasStarter],
  );
  const starter = starterList?.[0];
  const isBlank = useQuery(starter ? ["notebook", starter.id] : null, "isEmpty").data;
  useEffect(() => {
    if (starter) openNotebook(starter.id);
  }, [starter]);
  useEffect(() => {
    if (starter && isBlank === false) home.mutate.listStarter(starter).catch(setFailure);
  }, [starter, isBlank, home]);
  useEffect(() => {
    if (listed) retireStarterID(listed);
  }, [listed]);

  // Rethrown for the error boundary as they came, whether or not they are Errors
  /* eslint-disable typescript/only-throw-error */
  if (error) throw error;
  if (failure) throw failure;
  /* eslint-enable typescript/only-throw-error */
  return isEmpty ? starterList : listed;
}

/**
 * A notebook is deleted from Home alone, which works offline and cannot half fail. Every device
 * that hears of it then destroys its file there. The server keeps its database until the
 * account is deleted.
 *
 * Each is cleaned up once a page load: opening a file that is not here and destroying it costs
 * little. Not while it is shown: destroying closes the handle the page reads, and the list that
 * moves the page off it is a query of its own, which may hear of the deletion a moment later.
 */
const cleanedUp = new Set<string>();

export function useDeletedNotebookCleanup(shownID: NotebookID | undefined) {
  const deleted = useQuery("home", "deletedNotebooks").data;
  useEffect(() => {
    for (const id of deleted ?? []) {
      const file = client.file("notebook", id);
      if (id === shownID || cleanedUp.has(file)) continue;
      cleanedUp.add(file);
      client
        .open("notebook", id)
        .destroy()
        // Tried again on the next page load.
        .catch((error: unknown) => console.error("Couldn't delete a notebook's file", error));
    }
  }, [deleted, shownID]);
}

export function useNotebookListActions() {
  const { listed, open } = useNotebooks();
  const home = useDatabase("home");
  return {
    async add(name: string): Promise<void> {
      // Or the starter would leave the list.
      if (listed.length === 1) await home.mutate.listStarter(open);
      const id = newNotebookID();
      await home.mutate.addNotebook(id, name);
      openNotebook(id);
    },
    rename: (id: NotebookID, name: string) => home.mutate.renameNotebook(id, name),
    async remove(id: NotebookID): Promise<void> {
      await home.mutate.deleteNotebook(id);
      if (open.id !== id) return;
      const next = listed.find((notebook) => notebook.id !== id);
      if (next) openNotebook(next.id);
    },
  };
}

import { atom } from "nanostores";
import { newNotebookID } from "../libs/notebooks/notebook-list";
import type { NotebookID } from "../libs/notebooks/notebook-list";

// Which notebook is open is each device's own choice, so it is kept on the device, not synced.

const OPEN_KEY = "notebook:open-notebook";
const STARTER_KEY = "notebook:starter";

/** The notebook this device last opened, which may since have been deleted. */
export const $openNotebook = atom<NotebookID | null>(localStorage.getItem(OPEN_KEY));

export function openNotebook(id: NotebookID): void {
  localStorage.setItem(OPEN_KEY, id);
  $openNotebook.set(id);
}

/** Kept until it's listed, so that every tab, and a reload, shows the same starter. */
export function findOrCreateStarterID(): NotebookID {
  const kept = localStorage.getItem(STARTER_KEY);
  if (kept !== null) return kept;
  const id = newNotebookID();
  localStorage.setItem(STARTER_KEY, id);
  return id;
}

/** A listed ID can't name another starter: once its notebook is deleted, the ID is never listed again. */
export function retireStarterID(listed: readonly { id: NotebookID }[]): void {
  const kept = localStorage.getItem(STARTER_KEY);
  if (listed.some(({ id }) => id === kept)) localStorage.removeItem(STARTER_KEY);
}

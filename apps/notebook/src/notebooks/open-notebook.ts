import { atom } from "nanostores";
import { FIRST_NOTEBOOK } from "./notebook-list";
import type { NotebookID } from "./notebook-list";

// Which notebook is open is each device's own choice, so it is kept on the device, not synced.

const OPEN_KEY = "notebook:open-notebook";

function storedNotebook(): NotebookID {
  return localStorage.getItem(OPEN_KEY) ?? FIRST_NOTEBOOK;
}

/** The notebook this device last opened, which may since have been deleted. */
export const $openNotebook = atom<NotebookID>(storedNotebook());

export function openNotebook(id: NotebookID): void {
  localStorage.setItem(OPEN_KEY, id);
  $openNotebook.set(id);
}

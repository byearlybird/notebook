import { atom } from "nanostores";
import type { NotebookID } from "../libs/notebooks/notebook-list";

export type SettingsScreen =
  | { readonly kind: "main" }
  | { readonly kind: "notebooks" }
  | { readonly kind: "notebook"; readonly id: NotebookID };

export const $settingsOpen = atom(false);

/** Left as it is when the sheet closes, so the content doesn't change as it slides away. */
export const $settingsScreen = atom<SettingsScreen>({ kind: "main" });

export function openSettings(): void {
  $settingsScreen.set({ kind: "main" });
  $settingsOpen.set(true);
}

export function openNotebookSettings(): void {
  $settingsScreen.set({ kind: "notebooks" });
  $settingsOpen.set(true);
}

import { atom } from "@studio/utils";

// Module state, as with search: the sidebar opens the sheet, which the app renders.
export const $settingsOpen = atom(false);

export function openSettings(): void {
  $settingsOpen.set(true);
}

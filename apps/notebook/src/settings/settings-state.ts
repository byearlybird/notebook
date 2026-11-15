import { atom } from "nanostores";

// Module state, as with search: the sidebar and Home's top bar open the sheet, which the app renders.
export const $settingsOpen = atom(false);

export function openSettings(): void {
  $settingsOpen.set(true);
}

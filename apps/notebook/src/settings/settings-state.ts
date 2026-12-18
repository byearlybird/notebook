import { atom } from "nanostores";

export const $settingsOpen = atom(false);

export function openSettings(): void {
  $settingsOpen.set(true);
}

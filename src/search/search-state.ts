import { atom, onMount } from "nanostores";
import { matchesShortcut } from "../libs/entries/entry-keys";
import type { Shortcut } from "../libs/entries/entry-keys";

export const SEARCH_SHORTCUT: Shortcut = { key: "k", mod: true, shift: false, alt: false };

export const $searchOpen = atom(false);
export const $search = atom("");

onMount($searchOpen, () => {
  const onKeyDown = (event: KeyboardEvent) => {
    if (!matchesShortcut(event, SEARCH_SHORTCUT)) return;
    event.preventDefault();
    $searchOpen.set(!$searchOpen.get());
  };
  window.addEventListener("keydown", onKeyDown);
  return () => window.removeEventListener("keydown", onKeyDown);
});

export function openSearch(): void {
  $searchOpen.set(true);
}

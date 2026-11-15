import { atom, onMount } from "nanostores";
import { matchesShortcut } from "../editor/entry-keys";
import type { Shortcut } from "../editor/entry-keys";

/** Opens and closes search. The sidebar shows it as a hint, so the two can't drift apart. */
export const SEARCH_SHORTCUT: Shortcut = { key: "k", mod: true, shift: false, alt: false };

// Module state rather than component state: the sidebar, the tab bar's button and
// the shortcut all open the one palette, and reopening it to try the next
// result should find the search still there.
export const $searchOpen = atom(false);
export const $search = atom("");

// The shortcut is listened for while the palette is rendered, open or closed.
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

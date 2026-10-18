import { useSyncExternalStore } from "react";

// Tailwind's `lg` breakpoint, so markup styled with `lg:` agrees with the layout
// chosen here. Wide enough for the list and the open recipe side by side.
const desktopQuery = window.matchMedia("(min-width: 64rem)");

function subscribe(onChange: () => void) {
  desktopQuery.addEventListener("change", onChange);
  return () => desktopQuery.removeEventListener("change", onChange);
}

/**
 * Whether the window is wide enough for the desktop layout: the list beside the
 * open recipe, and its main actions in the header rather than a bottom bar.
 */
export function useIsDesktop() {
  return useSyncExternalStore(subscribe, () => desktopQuery.matches);
}

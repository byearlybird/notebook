import { useSyncExternalStore } from "react";

// Tailwind's `lg` breakpoint, so markup styled with `lg:` agrees with the layout
// chosen here. Wide enough for the sidebar, a list and its detail side by side.
const desktopQuery = window.matchMedia("(min-width: 64rem)");

function subscribe(onChange: () => void) {
  desktopQuery.addEventListener("change", onChange);
  return () => desktopQuery.removeEventListener("change", onChange);
}

/**
 * Whether the window is wide enough for the desktop layout: a sidebar instead of
 * the tab bar, lists beside what's open in them, and sheets from the right.
 */
function useIsDesktop() {
  return useSyncExternalStore(subscribe, () => desktopQuery.matches);
}

export { useIsDesktop };

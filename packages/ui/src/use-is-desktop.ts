import { useSyncExternalStore } from "react";

// Tailwind's `lg` breakpoint, so markup styled with `lg:` agrees with the layout
// chosen here. Made on first use, since tests import this package without a window.
let desktopQuery: MediaQueryList | undefined;
function getDesktopQuery(): MediaQueryList {
  desktopQuery ??= window.matchMedia("(min-width: 64rem)");
  return desktopQuery;
}

function subscribe(onChange: () => void) {
  const query = getDesktopQuery();
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

function getSnapshot(): boolean {
  return getDesktopQuery().matches;
}

export function useIsDesktop(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot);
}

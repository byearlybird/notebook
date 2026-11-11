import { atom } from "@studio/utils";
import type { DayKey } from "@studio/utils";

const ROUTE_NAMES = ["home", "tasks", "habits", "settings"] as const;

/** Each tab is a route. */
export type RouteName = (typeof ROUTE_NAMES)[number];

export const ROUTE_PATHS: Record<RouteName, string> = {
  home: "/",
  tasks: "/tasks",
  habits: "/habits",
  settings: "/settings",
};

/** The route `pathname` names, ignoring a trailing slash, or `undefined` when it names none. */
function matchRoute(pathname: string): RouteName | undefined {
  const path = pathname.replace(/\/$/, "") || "/";
  return ROUTE_NAMES.find((route) => ROUTE_PATHS[route] === path);
}

/** The route on screen, or `undefined` when the URL names none. */
export const $route = atom(matchRoute(window.location.pathname));

// Tabs replace their entry, but back and forward can still land on another URL
// of the app, such as one loaded before this page.
window.addEventListener("popstate", () => $route.set(matchRoute(window.location.pathname)));

/**
 * The day Tasks or search opened Home at; without one Home opens at today.
 * Kept here rather than in the URL, so a reload is back at today. `openCount`
 * tells one opening from the next, so opening a day while Home is on screen
 * starts Home over at it.
 */
export const $openDay = atom<{ dayKey: DayKey; openCount: number } | undefined>(undefined);

/**
 * Switches to a tab, replacing the history entry rather than pushing one, so a
 * tab is never something to swipe back to. Home opens at today.
 */
export function openTab(route: RouteName): void {
  $openDay.set(undefined);
  showRoute(route);
}

export function openHomeAt(dayKey: DayKey): void {
  $openDay.set({ dayKey, openCount: ($openDay.get()?.openCount ?? 0) + 1 });
  showRoute("home");
}

function showRoute(route: RouteName): void {
  window.history.replaceState(null, "", ROUTE_PATHS[route]);
  $route.set(route);
}

import { createRouter, openPage } from "@nanostores/router";
import type { DayKey } from "@studio/utils";
import { atom, computed } from "nanostores";
import type { NotebookSpace } from "../db";
import { readOpenedTasks } from "../tasks/opened-tasks";

export type TabName = "home" | "tasks" | "habits";

/**
 * The page on screen, read from the URL's path. The app's page has no address bar and the app
 * always loads `/`, so it opens at Home, at today; the path is what a reload keeps.
 */
export const $router = createRouter({
  home: "/",
  /** Home, opened at a day by Tasks, search or a pinned entry. */
  day: "/day/:dayKey",
  tasks: "/tasks",
  habits: "/habits",
});

/** The tab the page belongs to. A path no route matches shows Home. */
export const $tab = computed($router, (page): TabName => {
  if (page === undefined || page.route === "day") return "home";
  return page.route;
});

/**
 * How many times a day has been opened, which tells one opening from the next: opening the day
 * Home is already at leaves the path as it was, and must still start Home over at it.
 */
export const $dayOpenCount = atom(0);

/**
 * Counts presses of the Home tab while Home is already showing, each asking Home to go back to
 * today. Home moves there itself rather than starting over, so its mode and an edit in progress stay.
 */
export const $homeTodayRequest = atom(0);

/** Counts navigations, so a read for a tab left before it landed doesn't open it. */
let navigationCount = 0;

/**
 * Switches to a tab. Home opens at today, and pressing it again while there returns to today.
 * Tasks opens once its list is read, keeping the page before it on screen until then, so it
 * never shows empty for a moment first.
 */
export function openTab(tab: TabName, space: NotebookSpace): void {
  navigationCount += 1;
  if (tab === "home" && $router.get()?.route === "home") {
    $homeTodayRequest.set($homeTodayRequest.get() + 1);
    return;
  }
  if (tab === "tasks") {
    void openTasks(space);
    return;
  }
  openPage($router, tab);
}

async function openTasks(space: NotebookSpace): Promise<void> {
  const navigation = navigationCount;
  await readOpenedTasks(space);
  if (navigation !== navigationCount) return;
  openPage($router, "tasks");
}

export function openHomeAt(dayKey: DayKey): void {
  navigationCount += 1;
  $dayOpenCount.set($dayOpenCount.get() + 1);
  openPage($router, "day", { dayKey });
}

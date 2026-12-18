import { createRouter, openPage } from "@nanostores/router";
import type { DayKey } from "@studio/utils";
import { atom, computed } from "nanostores";
import type { NotebookDb } from "../db";
import { readOpenedTasks } from "../tasks/opened-tasks";

export type TabName = "home" | "tasks" | "habits";

export const $router = createRouter({
  home: "/",
  day: "/day/:dayKey",
  tasks: "/tasks",
  habits: "/habits",
});

export const $tab = computed($router, (page): TabName => {
  if (page === undefined || page.route === "day") return "home";
  return page.route;
});

/**
 * Tells one opening of a day from the next: opening the day Home is already at leaves the path as
 * it was, and must still start Home over at it.
 */
export const $dayOpenCount = atom(0);

/**
 * Counts presses of the Home tab while Home is already showing. Home moves to today itself rather
 * than starting over, so its mode and an edit in progress stay.
 */
export const $homeTodayRequest = atom(0);

let navigationCount = 0;

export function openTab(tab: TabName, db: NotebookDb): void {
  navigationCount += 1;
  if (tab === "home" && $router.get()?.route === "home") {
    $homeTodayRequest.set($homeTodayRequest.get() + 1);
    return;
  }
  if (tab === "tasks") {
    void openTasks(db);
    return;
  }
  openPage($router, tab);
}

async function openTasks(db: NotebookDb): Promise<void> {
  const navigation = navigationCount;
  await readOpenedTasks(db);
  if (navigation !== navigationCount) return;
  openPage($router, "tasks");
}

export function openHomeAt(dayKey: DayKey): void {
  navigationCount += 1;
  $dayOpenCount.set($dayOpenCount.get() + 1);
  openPage($router, "day", { dayKey });
}

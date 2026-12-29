import { createRouter } from "@byearlybird/router/react";
import { atom } from "nanostores";
import type { DayKey } from "../utils/date";
import type { NotebookDb } from "../db";
import { DailyNotesView } from "../home/daily-notes-view";
import { readOpenedTasks } from "../tasks/opened-tasks";
import { dayPage, habitsPage, homePage, tasksPage } from "./pages";
import { ReadFailed } from "./read-failed";

export type TabName = "home" | "tasks" | "habits";

export const router = createRouter({
  notFound: DailyNotesView,
  error: ReadFailed,
  routes: [
    homePage.at("/"),
    dayPage.at("/day/:dayKey"),
    tasksPage.at("/tasks"),
    habitsPage.at("/habits"),
  ],
});

export function shownTab(): TabName {
  const path = router.$path.get();
  if (path === "/tasks") return "tasks";
  if (path === "/habits") return "habits";
  return "home";
}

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
  if (tab === "home" && window.location.pathname === "/") {
    $homeTodayRequest.set($homeTodayRequest.get() + 1);
    return;
  }
  if (tab === "tasks") {
    void openTasks(db);
    return;
  }
  router.push(tab === "home" ? "/" : "/habits");
}

async function openTasks(db: NotebookDb): Promise<void> {
  const navigation = navigationCount;
  await readOpenedTasks(db);
  if (navigation !== navigationCount) return;
  router.push("/tasks");
}

export function openHomeAt(dayKey: DayKey): void {
  navigationCount += 1;
  $dayOpenCount.set($dayOpenCount.get() + 1);
  router.push("/day/:dayKey", { params: { dayKey } });
}

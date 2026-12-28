import { createLayout, createRouter } from "@byearlybird/router/react";
import { atom } from "nanostores";
import type { DayKey } from "../utils/date";
import type { NotebookDb } from "../db";
import { DailyNotesView } from "../home/daily-notes-view";
import { readOpenedTasks } from "../tasks/opened-tasks";
import { dayPage, habitsPage, homePage, tasksPage } from "./pages";
import { ReadFailed } from "./read-failed";

export type TabName = "home" | "tasks" | "habits";

/** Adds nothing around its pages. The router doesn't say which page is up, only its layouts. */
const tabLayout = createLayout({ component: ({ children }) => children });

const homeTab = tabLayout.wrap([homePage.at("/"), dayPage.at("/day/:dayKey")]);
const tasksTab = tabLayout.wrap([tasksPage.at("/tasks")]);
const habitsTab = tabLayout.wrap([habitsPage.at("/habits")]);

export const router = createRouter({
  notFound: DailyNotesView,
  error: ReadFailed,
  routes: [homeTab, tasksTab, habitsTab],
});

export function shownTab(): TabName {
  const view = router.$view.get();
  if (view.kind !== "ready" && view.kind !== "error") return "home";
  const shown = view.layouts.map((layout) => layout.node);
  if (shown.includes(tasksTab)) return "tasks";
  if (shown.includes(habitsTab)) return "habits";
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

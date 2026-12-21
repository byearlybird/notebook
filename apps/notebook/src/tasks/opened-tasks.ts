import { atom } from "nanostores";
import type { NotebookDb } from "../db";
import type { ListedTask } from "../libs/entries/task-queries";

/** Undefined after a reload at `/tasks`, which opens it unread. */
export const $openedTasks = atom<ListedTask[] | undefined>(undefined);

export async function readOpenedTasks(db: NotebookDb): Promise<void> {
  // Opens Tasks anyway on a failure: its own read fails too, and the page's error boundary says so.
  const tasks = await db.query.listedTasks([]).catch(() => undefined);
  $openedTasks.set(tasks);
}

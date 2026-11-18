import { atom } from "nanostores";
import type { NotebookSpace } from "../db";
import { readListedTasks } from "./task-queries";
import type { ListedTask } from "./task-queries";

/**
 * The task list read as Tasks opened, which Tasks shows until its own live
 * read lands. Undefined after a reload at `/tasks`, which opens it unread.
 */
export const $openedTasks = atom<ListedTask[] | undefined>(undefined);

/** Reads the list Tasks opens with, for `openTab` to read before it opens the page. */
export async function readOpenedTasks(space: NotebookSpace): Promise<void> {
  // Opens Tasks anyway on a failure: its own read fails too, and the page's error boundary says so.
  const tasks = await space.read((tx) => readListedTasks(tx, [])).catch(() => undefined);
  $openedTasks.set(tasks);
}

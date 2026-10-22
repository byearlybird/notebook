import type { ReadTransaction } from "@byearlybird/starling-client";
import { useLastRead, useLiveQuery } from "@studio/app";
import { localDayKey, startOfWeek } from "@studio/utils";
import { wholeEntries, type collections } from "../db.ts";
import { compareEntries, nestEntries, topLevelEntries } from "../entries/entry-model.ts";
import type { EntryNode } from "../entries/entry-model.ts";
import { compareRoots } from "../entries/entry-queries.ts";
import type { Entry, EntryID } from "../entries/entry-schema.ts";
import { useNotebookSpace } from "../entries/use-notebook.ts";

export type TaskEntry = Extract<Entry, { kind: "task" }>;

/** A task, with the text of the entry it sits under, if any, to say what it belongs to. */
export type ListedTask = { task: TaskEntry; parentText: string | null };

export type TaskSections = { today: ListedTask[]; past: ListedTask[]; upcoming: ListedTask[] };

/** The tasks in the trees with one of listedIds, depth first, so they read in the notebook's order. */
export function collectTasks(nodes: EntryNode[], listedIds: ReadonlySet<EntryID>): ListedTask[] {
  const tasks: ListedTask[] = [];
  const visit = (node: EntryNode, parentText: string | null) => {
    if (node.kind === "task" && listedIds.has(node.id)) tasks.push({ task: node, parentText });
    for (const child of node.children) visit(child, node.text || null);
  };
  for (const node of nodes) visit(node, null);
  return tasks;
}

/**
 * Splits tasks by when they're filed relative to today: a day's tasks by their
 * day, a week's by their week. Today holds today's tasks, then this week's.
 * Past runs newest first, so the most recent slips are on top; upcoming runs
 * soonest first. Tasks filed together keep the order they came in.
 */
export function taskSections(tasks: ListedTask[], today: Date): TaskSections {
  const todayKey = localDayKey(today);
  const weekKey = localDayKey(startOfWeek(today));
  const todays: ListedTask[] = [];
  const thisWeeks: ListedTask[] = [];
  const past: ListedTask[] = [];
  const upcoming: ListedTask[] = [];
  for (const listed of tasks) {
    const { period, date } = listed.task;
    const currentKey = period === "week" ? weekKey : todayKey;
    // ISO calendar dates have the same lexical and chronological order.
    if (date < currentKey) past.push(listed);
    else if (date > currentKey) upcoming.push(listed);
    else if (period === "week") thisWeeks.push(listed);
    else todays.push(listed);
  }
  // toSorted is stable, so ties keep their incoming order.
  const byDate = (left: ListedTask, right: ListedTask) =>
    left.task.date < right.task.date ? -1 : left.task.date > right.task.date ? 1 : 0;
  return {
    today: [...todays, ...thisWeeks],
    past: past.toSorted((left, right) => byDate(right, left)),
    upcoming: upcoming.toSorted(byDate),
  };
}

/**
 * Every incomplete task in the notebook, in the order its day or week shows
 * it. Tasks in keptIds are listed even once complete.
 */
export async function readListedTasks(
  tx: ReadTransaction<typeof collections>,
  keptIds: readonly EntryID[],
): Promise<ListedTask[]> {
  // No index covers kind or status, so this reads every entry once and picks
  // from them here; a notebook's worth is small enough that it hasn't mattered.
  const entries = wholeEntries(await tx.query("entries"));
  const kept = new Set(keptIds);
  const tasks: TaskEntry[] = [];
  for (const entry of entries) {
    if (entry.kind !== "task") continue;
    if (entry.status === "incomplete" || kept.has(entry.id)) tasks.push(entry);
  }
  if (tasks.length === 0) return [];
  // A child is filed with its root, so keeping each filing that holds a task
  // keeps whole trees: the task's place among its siblings, and the entry it
  // sits under.
  const filings = new Set(tasks.map((task) => `${task.period}/${task.date}`));
  const rows = entries
    .filter((entry) => filings.has(`${entry.period}/${entry.date}`))
    .sort(compareEntries);
  return collectTasks(
    nestEntries(rows, topLevelEntries(rows).toSorted(compareRoots)),
    new Set(tasks.map((task) => task.id)),
  );
}

/**
 * The listed tasks, kept current. keptIds holds tasks ticked off on screen, so
 * one stays where it was rather than vanishing under the pointer. Undefined
 * until the first read.
 */
export function useListedTasks(keptIds: readonly EntryID[]): ListedTask[] | undefined {
  const latest = useLiveQuery(useNotebookSpace(), (tx) => readListedTasks(tx, keptIds), [keptIds]);
  // A new keptIds starts the read over; the last list stays on screen until it lands.
  return useLastRead(latest);
}

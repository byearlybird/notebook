import type { ReadTransaction } from "@byearlybird/starling-client";
import { useLastRead, useLiveQuery } from "@studio/app";
import { localDayKey } from "@studio/utils";
import { wholeEntries } from "../db";
import type { collections } from "../db";
import { compareEntries, nestEntries, topLevelEntries } from "../entries/entry-model";
import type { EntryNode } from "../entries/entry-model";
import { compareRoots } from "../entries/entry-queries";
import type { Entry, EntryID } from "../entries/entry-schema";
import { useNotebookSpace } from "../entries/use-notebook";

export type TaskEntry = Extract<Entry, { kind: "task" }>;

/**
 * A task, with the text of the entry it sits under, if any, to say what it
 * belongs to, and whether any entries sit under it.
 */
export type ListedTask = { task: TaskEntry; parentText: string | null; hasChildren: boolean };

export type TaskSections = { today: ListedTask[]; past: ListedTask[]; upcoming: ListedTask[] };

/** The tasks in the trees with one of listedIds, depth first, so they read in the notebook's order. */
export function collectTasks(nodes: EntryNode[], listedIds: ReadonlySet<EntryID>): ListedTask[] {
  const tasks: ListedTask[] = [];
  const visit = (node: EntryNode, parentText: string | null) => {
    if (node.kind === "task" && listedIds.has(node.id)) {
      tasks.push({ task: node, parentText, hasChildren: node.children.length > 0 });
    }
    for (const child of node.children) visit(child, node.text || null);
  };
  for (const node of nodes) visit(node, null);
  return tasks;
}

/**
 * Splits tasks by their day relative to today. Past runs newest first, so the
 * most recent slips are on top; upcoming runs soonest first. Tasks filed on
 * the same day keep the order they came in.
 */
export function taskSections(tasks: ListedTask[], today: Date): TaskSections {
  const todayKey = localDayKey(today);
  const todays: ListedTask[] = [];
  const past: ListedTask[] = [];
  const upcoming: ListedTask[] = [];
  for (const listed of tasks) {
    const { date } = listed.task;
    // ISO calendar dates have the same lexical and chronological order.
    if (date < todayKey) past.push(listed);
    else if (date > todayKey) upcoming.push(listed);
    else todays.push(listed);
  }
  // toSorted is stable, so ties keep their incoming order.
  const byDate = (left: ListedTask, right: ListedTask) =>
    left.task.date < right.task.date ? -1 : left.task.date > right.task.date ? 1 : 0;
  return {
    today: todays,
    past: past.toSorted((left, right) => byDate(right, left)),
    upcoming: upcoming.toSorted(byDate),
  };
}

/**
 * Every incomplete task in the notebook, in the order its day shows it. Tasks
 * in keptIds are listed even once complete.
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
  // A child is filed with its root, so keeping each day that holds a task
  // keeps whole trees: the task's place among its siblings, and the entry it
  // sits under.
  const dates = new Set(tasks.map((task) => task.date));
  const rows = entries.filter((entry) => dates.has(entry.date)).sort(compareEntries);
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

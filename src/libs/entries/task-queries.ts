import type { ReadTx } from "@byearlybird/starling-client/worker";
import { compareStrings } from "../../utils/compare-strings";
import {
  formatCalendarDate,
  formatRelativeDay,
  formatWeekday,
  isSameDay,
  localDayFromKey,
  localDayKey,
} from "../../utils/date";
import type { DayKey } from "../../utils/date";
import { recordsIn } from "../collections";
import { compareEntries, nestEntries, topLevelEntries } from "./entry-model";
import type { EntryNode } from "./entry-model";
import { compareRoots } from "./entry-queries";
import type { Entry, EntryCollections, EntryID } from "./entry-schema";

const { row, rows } = recordsIn<EntryCollections>();

export type TaskEntry = Extract<Entry, { kind: "task" }>;

export type ListedTask = { task: TaskEntry; parentText: string | null; hasChildren: boolean };

/** A task under another entry moves only with it, so it can't be moved by itself. */
export function canMove(task: TaskEntry): boolean {
  return task.parentId === null;
}

/** The day tasks are filed on, or null for today, which the Today section already says. */
export function filedLabel(filedOn: DayKey, today: Date): string | null {
  const date = localDayFromKey(filedOn);
  if (isSameDay(date, today)) return null;
  const relative = formatRelativeDay(date, today);
  if (relative) return relative;
  return `${formatWeekday(date, "short")}, ${formatCalendarDate(date, { now: today })}`;
}

type TaskSections = { today: ListedTask[]; past: ListedTask[]; upcoming: ListedTask[] };

function collectTasks(nodes: EntryNode[], listedIds: ReadonlySet<EntryID>): ListedTask[] {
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

export function taskSections(tasks: ListedTask[], today: Date): TaskSections {
  const todayKey = localDayKey(today);
  const todays: ListedTask[] = [];
  const past: ListedTask[] = [];
  const upcoming: ListedTask[] = [];
  for (const listed of tasks) {
    const { date } = listed.task;
    if (date < todayKey) past.push(listed);
    else if (date > todayKey) upcoming.push(listed);
    else todays.push(listed);
  }
  const byDate = (left: ListedTask, right: ListedTask) =>
    compareStrings(left.task.date, right.task.date);
  return {
    today: todays,
    past: past.toSorted((left, right) => byDate(right, left)),
    upcoming: upcoming.toSorted(byDate),
  };
}

/**
 * StarlingDB tests each entry against every date in turn, so past about a hundred that takes longer
 * than decrypting every entry.
 */
const MAX_DATES_IN_QUERY = 50;

export function readListedTasks(
  tx: ReadTx<EntryCollections>,
  keptIds: readonly EntryID[],
): ListedTask[] {
  // Filtered by StarlingDB, as reading an account's entry decrypts its text.
  const listed = rows(tx, "entries", { where: { kind: "task", status: "incomplete" } });
  for (const id of keptIds) {
    const entry = row(tx, "entries", id);
    if (entry?.kind === "task") listed.push(entry);
  }
  if (listed.length === 0) return [];
  // A child is filed with its root, so reading each day that holds a task
  // reads whole trees: the task's place among its siblings, and the entry it
  // sits under.
  const dates = new Set(listed.map((task) => task.date));
  const query = dates.size <= MAX_DATES_IN_QUERY ? { where: { date: { in: [...dates] } } } : {};
  const shown = rows(tx, "entries", query)
    .filter((entry) => dates.has(entry.date))
    .sort(compareEntries);
  return collectTasks(
    nestEntries(shown, topLevelEntries(shown).toSorted(compareRoots)),
    new Set(listed.map((task) => task.id)),
  );
}

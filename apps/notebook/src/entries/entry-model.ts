import type { Entry, EntryType } from "./entry-schema.ts";

type TaskStatus = Extract<Entry, { type: "task" }>["status"];

/** What a row says, independent of its identity, filing and placement. */
export type Content =
  | { type: "note"; text: string; status: null }
  | { type: "task"; text: string; status: TaskStatus };

/** An entry together with its nested children, with ordering already applied. */
export type EntryNode = Entry & { children: EntryNode[] };

/** A row being composed at a particular day and nesting level, not yet an Entry. */
export type Draft = { date: Date; parentId: string | null; content: Content };

export type EntryDay = {
  key: string;
  date: Date;
  entries: EntryNode[];
};

export const TYPE_LABEL = {
  note: "Note",
  task: "Task",
} as const satisfies Record<EntryType, string>;

function compareStrings(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

export function compareEntries(left: Entry, right: Entry): number {
  return compareStrings(left.sortKey, right.sortKey) || compareStrings(left.id, right.id);
}

/** Every entry keyed by its own id. */
export function entriesById(entries: Entry[]): Map<string, Entry> {
  return new Map(entries.map((entry) => [entry.id, entry]));
}

/** Every entry keyed by its parentId, with root entries under null. */
export function childrenByParent(entries: Entry[]): Map<string | null, Entry[]> {
  const byParent = new Map<string | null, Entry[]>();
  for (const entry of entries) {
    const siblings = byParent.get(entry.parentId);
    if (siblings) siblings.push(entry);
    else byParent.set(entry.parentId, [entry]);
  }
  return byParent;
}

/** Preserves arbitrary-depth data even though the current editor caps new trees at three levels. */
export function nestEntries(entries: Entry[], roots: Entry[]): EntryNode[] {
  const byParent = childrenByParent(entries);
  const toNode = (entry: Entry): EntryNode => ({
    ...entry,
    // The live query supplies sibling rank and id order before grouping.
    children: (byParent.get(entry.id) ?? []).map(toNode),
  });
  return roots.map(toNode);
}

export function emptyContent(type: EntryType): Content {
  return type === "task"
    ? { type, text: "", status: "incomplete" }
    : { type, text: "", status: null };
}

/** Switching to a task always starts it incomplete; a note has a null status. */
export function withType(content: Content, type: EntryType): Content {
  if (content.type === type) return content;
  return type === "task"
    ? { type, text: content.text, status: "incomplete" }
    : { type, text: content.text, status: null };
}

/**
 * Rebuilds content so type and status remain one valid pair. Content is taken
 * field by field because callers pass whole rows, and a row rendered as a tree
 * node carries `children` that must not reach the entry.
 */
export function withContent(entry: Entry, content: Content): Entry {
  const placement = {
    id: entry.id,
    createdAt: entry.createdAt,
    date: entry.date,
    period: entry.period,
    sortKey: entry.sortKey,
    parentId: entry.parentId,
  };
  return content.type === "task"
    ? { ...placement, type: "task", text: content.text, status: content.status }
    : { ...placement, type: "note", text: content.text, status: null };
}

export function toggleStatus(content: Content): Content {
  if (content.type !== "task") return content;
  return {
    ...content,
    status: content.status === "complete" ? "incomplete" : "complete",
  };
}

export type { Entry, EntryPeriod, EntryType } from "./entry-schema.ts";

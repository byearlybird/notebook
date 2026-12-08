import { absurd } from "@studio/utils";
import type { DayKey } from "@studio/utils";
import type { Display, Entry, EntryID, EntryKind, Placement, TaskStatus } from "./entry-schema";

/** What a row says, independent of its identity, filing and placement. */
export type Content =
  | { readonly kind: "note"; readonly text: string; readonly status: null }
  | { readonly kind: "task"; readonly text: string; readonly status: TaskStatus };

/** An entry together with its nested children, with ordering already applied. */
export type EntryNode = Entry & { children: EntryNode[] };

export type SiblingPosition =
  | { kind: "start" }
  | { kind: "after"; entryId: EntryID }
  | { kind: "end" };

export type EntryDay = {
  key: DayKey;
  date: Date;
  entries: EntryNode[];
};

export const KIND_LABEL = {
  note: "Note",
  task: "Task",
} as const satisfies Record<EntryKind, string>;

export function compareStrings(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

/**
 * Whether an entry filed under parentId is pinned. Only a root is pinned; every
 * write that files an entry goes through this, so nesting one drops its pin.
 */
export function pinnedAt(parentId: EntryID | null, pinned: boolean): boolean {
  return parentId === null && pinned;
}

export function compareEntries(left: Entry, right: Entry): number {
  return compareStrings(left.sortKey, right.sortKey) || compareStrings(left.id, right.id);
}

/** Every entry keyed by its parentId, with root entries under null. */
function childrenByParent(entries: Entry[]): Map<EntryID | null, Entry[]> {
  const byParent = new Map<EntryID | null, Entry[]>();
  for (const entry of entries) {
    const siblings = byParent.get(entry.parentId);
    if (siblings) siblings.push(entry);
    else byParent.set(entry.parentId, [entry]);
  }
  return byParent;
}

/**
 * Entries that show at the top level: those filed as roots, and any whose chain
 * of parents never reaches one. Synced edits from two devices can leave such a
 * chain: a child added under an entry deleted elsewhere, two entries indented
 * under each other, or a child left on its root's old date. Showing them as
 * roots keeps them editable rather than silently hidden.
 */
export function topLevelEntries(entries: Entry[]): Entry[] {
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  const reachesRoot = (entry: Entry): boolean => {
    const visited = new Set<EntryID>();
    for (let current: Entry | undefined = entry; current;) {
      if (current.parentId === null) return true;
      if (visited.has(current.id)) return false;
      visited.add(current.id);
      current = byId.get(current.parentId);
    }
    return false;
  };
  return entries.filter((entry) => entry.parentId === null || !reachesRoot(entry));
}

/**
 * Preserves arbitrary-depth data even though the current editor caps new trees
 * at three levels. Each entry shows once: a root already nested under an
 * earlier one is skipped, and a cycle of parents stops where it repeats.
 */
export function nestEntries(entries: Entry[], roots: Entry[]): EntryNode[] {
  const byParent = childrenByParent(entries);
  const placed = new Set<EntryID>();
  const toNode = (entry: Entry): EntryNode => {
    placed.add(entry.id);
    const children: EntryNode[] = [];
    // The live query supplies sibling rank and id order before grouping.
    for (const child of byParent.get(entry.id) ?? []) {
      if (!placed.has(child.id)) children.push(toNode(child));
    }
    return { ...entry, children };
  };
  const nodes: EntryNode[] = [];
  for (const root of roots) {
    if (!placed.has(root.id)) nodes.push(toNode(root));
  }
  return nodes;
}

/**
 * The days of next, each replaced by the day of previous with the same key
 * when it reads the same: the same entries, saying the same, in the same order.
 * Every read builds its days anew, so this is what lets a view memoized on a
 * day skip the days a read didn't change.
 */
export function keepUnchangedDays(previous: EntryDay[], next: EntryDay[]): EntryDay[] {
  const previousByKey = new Map(previous.map((day) => [day.key, day]));
  return next.map((day) => {
    const before = previousByKey.get(day.key);
    if (!before || before.date.getTime() !== day.date.getTime()) return day;
    // Compared as text, so a field added to an entry later is compared too.
    return JSON.stringify(before.entries) === JSON.stringify(day.entries) ? before : day;
  });
}

/** Levels a node and its descendants span, collapsed or not: 1 for an entry with no children. */
export function treeHeight(node: EntryNode): number {
  let height = 0;
  for (const child of node.children) height = Math.max(height, treeHeight(child));
  return height + 1;
}

/** A task always starts incomplete; a note has a null status. */
export function contentOfKind(kind: EntryKind, text: string): Content {
  switch (kind) {
    case "task":
      return { kind, text, status: "incomplete" };
    case "note":
      return { kind, text, status: null };
    default:
      return absurd(kind);
  }
}

export function withKind(content: Content, kind: EntryKind): Content {
  if (content.kind === kind) return content;
  return contentOfKind(kind, content.text);
}

/**
 * An entry from its placement, display and content, so kind and status remain
 * one valid pair. Each is taken field by field because callers pass whole rows,
 * and a row rendered as a tree node carries `children` that must not reach the
 * entry.
 */
export function withContent(placement: Placement & Display, content: Content): Entry {
  const { id, createdAt, date, sortKey, parentId, pinned, collapsed } = placement;
  const base = { id, createdAt, date, sortKey, parentId, pinned, collapsed };
  switch (content.kind) {
    case "task":
      return { ...base, kind: "task", text: content.text, status: content.status };
    case "note":
      return { ...base, kind: "note", text: content.text, status: null };
    default:
      // A row read from storage isn't checked, and one with no valid kind
      // would otherwise come back as undefined and slip through as a missing entry.
      return absurd(content);
  }
}

/** What the task's checkbox makes of a status: it completes an open task, and reopens a completed or cancelled one. */
export function tickedStatus(current: TaskStatus): TaskStatus {
  return current === "incomplete" ? "complete" : "incomplete";
}

/** What asking for status makes of a task's current one: that status, or open again if it already has it. */
export function toggledStatus(current: TaskStatus, status: TaskStatus): TaskStatus {
  return current === status ? "incomplete" : status;
}

/**
 * One change to an entry's content, as data a mutator can be sent. `tick` is the checkbox, and
 * `toggleStatus` asks for a status; `setStatus` and both of those leave a note, which has no
 * status, as it is.
 */
export type ContentEdit =
  | { kind: "setText"; text: string }
  | { kind: "setKind"; entryKind: EntryKind }
  | { kind: "setStatus"; status: TaskStatus }
  | { kind: "tick" }
  | { kind: "toggleStatus"; status: TaskStatus };

export function edited(content: Content, edit: ContentEdit): Content {
  switch (edit.kind) {
    case "setText":
      return { ...content, text: edit.text };
    case "setKind":
      return withKind(content, edit.entryKind);
    case "setStatus":
      return content.kind === "task" ? { ...content, status: edit.status } : content;
    case "tick":
      return toggleStatus(content);
    case "toggleStatus":
      return toggleTaskStatus(content, edit.status);
    default:
      return absurd(edit);
  }
}

export function toggleStatus(content: Content): Content {
  if (content.kind !== "task") return content;
  return { ...content, status: tickedStatus(content.status) };
}

export function toggleTaskStatus(content: Content, status: TaskStatus): Content {
  if (content.kind !== "task") return content;
  return { ...content, status: toggledStatus(content.status, status) };
}

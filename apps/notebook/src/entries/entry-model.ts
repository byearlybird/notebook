import { absurd } from "@studio/utils";
import type { DayKey } from "@studio/utils";
import type { Display, Entry, EntryID, EntryKind, Placement, TaskStatus } from "./entry-schema";

export type Content =
  | { readonly kind: "note"; readonly text: string; readonly status: null }
  | { readonly kind: "task"; readonly text: string; readonly status: TaskStatus };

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

/** Every write that files an entry goes through this, so nesting one drops its pin. */
export function pinnedAt(parentId: EntryID | null, pinned: boolean): boolean {
  return parentId === null && pinned;
}

export function compareEntries(left: Entry, right: Entry): number {
  return compareStrings(left.sortKey, right.sortKey) || compareStrings(left.id, right.id);
}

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
 * Includes entries whose chain of parents never reaches a root. Synced edits from two devices can
 * leave one: a child added under an entry deleted elsewhere, two entries indented under each other,
 * or a child left on its root's old date. Showing them as roots keeps them editable rather than
 * silently hidden.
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
 * Stored trees can be deeper than the editor allows, and a cycle of parents stops where it repeats.
 */
export function nestEntries(entries: Entry[], roots: Entry[]): EntryNode[] {
  const byParent = childrenByParent(entries);
  const placed = new Set<EntryID>();
  const toNode = (entry: Entry): EntryNode => {
    placed.add(entry.id);
    const children: EntryNode[] = [];
    // The query has already put siblings in order.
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
 * Every read builds its days anew, so this lets a view memoized on a day skip the days a read
 * didn't change.
 */
export function keepUnchangedDays(previous: EntryDay[], next: EntryDay[]): EntryDay[] {
  const previousByKey = new Map(previous.map((day) => [day.key, day]));
  return next.map((day) => {
    const before = previousByKey.get(day.key);
    if (!before || before.date.getTime() !== day.date.getTime()) return day;
    return JSON.stringify(before.entries) === JSON.stringify(day.entries) ? before : day;
  });
}

export function treeHeight(node: EntryNode): number {
  let height = 0;
  for (const child of node.children) height = Math.max(height, treeHeight(child));
  return height + 1;
}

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
 * Taken field by field because callers pass whole rows, and a row rendered as a tree node carries
 * `children` that must not reach the entry.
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

export function tickedStatus(current: TaskStatus): TaskStatus {
  return current === "incomplete" ? "complete" : "incomplete";
}

export type ContentEdit =
  | { kind: "setText"; text: string }
  | { kind: "setKind"; entryKind: EntryKind }
  | { kind: "setStatus"; status: TaskStatus }
  | { kind: "tick" };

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
    default:
      return absurd(edit);
  }
}

export function toggleStatus(content: Content): Content {
  if (content.kind !== "task") return content;
  return { ...content, status: tickedStatus(content.status) };
}

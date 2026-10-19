import type { Display, Entry, EntryID, EntryKind, Placement, TaskStatus } from "./entry-schema.ts";

/** What a row says, independent of its identity, filing and placement. */
export type Content =
  | { readonly kind: "note"; readonly text: string; readonly status: null }
  | { readonly kind: "task"; readonly text: string; readonly status: TaskStatus }
  | { readonly kind: "mood"; readonly text: string; readonly status: null };

/** An entry together with its nested children, with ordering already applied. */
export type EntryNode = Entry & { children: EntryNode[] };

/** Where a draft sits among its siblings: right after one of them, or after them all. */
export type DraftPosition = { kind: "end" } | { kind: "after"; entryId: EntryID };

/**
 * A row being composed at a particular day and nesting level, not yet an Entry.
 * It holds the id it will be stored under, so a draft can be placed after one
 * that is still saving.
 */
export type Draft = {
  id: EntryID;
  date: Date;
  parentId: EntryID | null;
  position: DraftPosition;
  content: Content;
};

export type EntryDay = {
  key: string;
  date: Date;
  entries: EntryNode[];
};

export const KIND_LABEL = {
  note: "Note",
  task: "Task",
  mood: "Mood",
} as const satisfies Record<EntryKind, string>;

function compareStrings(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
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

/** A task always starts incomplete; a note or mood has a null status. */
export function contentOfKind(kind: EntryKind, text: string): Content {
  switch (kind) {
    case "task":
      return { kind, text, status: "incomplete" };
    case "note":
    case "mood":
      return { kind, text, status: null };
  }
}

export function emptyContent(kind: EntryKind): Content {
  return contentOfKind(kind, "");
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
  const { id, createdAt, date, period, sortKey, parentId, collapsed } = placement;
  const base = { id, createdAt, date, period, sortKey, parentId, collapsed };
  switch (content.kind) {
    case "task":
      return { ...base, kind: "task", text: content.text, status: content.status };
    case "note":
    case "mood":
      return { ...base, kind: content.kind, text: content.text, status: null };
  }
}

export function toggleStatus(content: Content): Content {
  if (content.kind !== "task") return content;
  return {
    ...content,
    status: content.status === "complete" ? "incomplete" : "complete",
  };
}

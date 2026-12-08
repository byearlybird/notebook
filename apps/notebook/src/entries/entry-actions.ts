import { absurd, localDayKey } from "@studio/utils";
import type { DayKey } from "@studio/utils";
import { generateKeyBetween, generateNKeysBetween } from "jittered-fractional-indexing";
import { insert, row, rows } from "../records";
import type { NotebookDb } from "../db";
import type { NotebookTx } from "../records";
import { compareEntries, edited, pinnedAt, withContent } from "./entry-model";
import { newEntryID } from "./entry-schema";
import type { Content, ContentEdit, SiblingPosition } from "./entry-model";
import type { Entry, EntryID, TaskStatus } from "./entry-schema";

type Tx = NotebookTx;

/** Writes only the content fields, so an edit never overwrites another device's placement changes. */
function writeContent(tx: Tx, entry: Entry, content: Content): void {
  const next = withContent(entry, content);
  const { text } = next;
  tx.update(
    "entries",
    entry.id,
    next.kind === "task"
      ? { kind: "task", text, status: next.status }
      : { kind: "note", text, status: null },
  );
}

/** The entries whose parent is one of parentIds, which holds at least one. */
function childrenOf(tx: Tx, parentIds: EntryID[]): Entry[] {
  // Every query scans the whole collection, so the parents share one.
  return rows(tx, "entries", { where: { parentId: { in: parentIds } } });
}

/** Every descendant id of id, at any depth, for a cascading delete. */
function descendantIds(tx: Tx, id: EntryID): EntryID[] {
  const ids: EntryID[] = [];
  const visited = new Set([id]);
  for (let level = [id]; level.length > 0;) {
    const children = childrenOf(tx, level);
    level = children.map((child) => child.id).filter((childId) => !visited.has(childId));
    for (const childId of level) visited.add(childId);
    ids.push(...level);
  }
  return ids;
}

/** Nested entries are filed with their root, so the whole tree moves together. */
function refileDescendants(tx: Tx, id: EntryID, date: DayKey): void {
  for (const descendantId of descendantIds(tx, id)) {
    tx.update("entries", descendantId, { date });
  }
}

/** items under the key each gives, in order. `Map.groupBy` does this, but not yet on every iPhone the app runs on. */
function groupedBy<Item, Key>(items: Item[], keyOf: (item: Item) => Key): Map<Key, Item[]> {
  const groups = new Map<Key, Item[]>();
  for (const item of items) {
    const key = keyOf(item);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return groups;
}

/** The stored entries behind ids, in order, skipping any that no longer exist. */
function storedEntries(tx: Tx, ids: EntryID[]): Entry[] {
  const stored: Entry[] = [];
  for (const id of ids) {
    const entry = row(tx, "entries", id);
    if (entry) stored.push(entry);
  }
  return stored;
}

function makeEntry(
  content: Content,
  date: DayKey,
  sortKey: string,
  parentId: EntryID | null,
  id: EntryID,
): Entry {
  return withContent(
    {
      id,
      createdAt: new Date().toISOString(),
      date,
      sortKey,
      parentId,
      pinned: false,
      collapsed: false,
    },
    content,
  );
}

/** The entries whose fractional ranks can be compared directly. */
function entriesInScope(tx: Tx, parentId: EntryID | null, date: DayKey): Entry[] {
  if (parentId !== null) return childrenOf(tx, [parentId]);
  return rows(tx, "entries", {
    where: { date, parentId: null },
  });
}

function appendSortKey(entries: Entry[]): string {
  const last = entries.toSorted(compareEntries).at(-1);
  return generateKeyBetween(last?.sortKey, null);
}

/** count ranks, in order, right after `after` and before the sibling that follows it; null when `after` isn't among siblings. */
function sortKeysAfter(siblings: Entry[], after: EntryID, count: number): string[] | null {
  const ordered = siblings.toSorted(compareEntries);
  const index = ordered.findIndex((entry) => entry.id === after);
  if (index === -1) return null;
  return generateNKeysBetween(ordered[index]!.sortKey, ordered[index + 1]?.sortKey, count);
}

/** A rank for a new sibling at position; one placed after an entry that is no longer a sibling goes last. */
function sortKeyFor(siblings: Entry[], position: SiblingPosition): string {
  switch (position.kind) {
    case "start":
      return generateKeyBetween(null, siblings.toSorted(compareEntries)[0]?.sortKey);
    case "after":
      return sortKeysAfter(siblings, position.entryId, 1)?.[0] ?? appendSortKey(siblings);
    case "end":
      return appendSortKey(siblings);
    default:
      return absurd(position);
  }
}

function sortKeyAt(ordered: Entry[], entryId: EntryID): string | null {
  const index = ordered.findIndex((entry) => entry.id === entryId);
  if (index === -1) return null;
  return generateKeyBetween(ordered[index - 1]?.sortKey, ordered[index + 1]?.sortKey);
}

/**
 * Where a move files the entry. A child is filed with its new parent, and an
 * entry can't move under itself or its own descendants, which would cut the
 * tree off from its root.
 */
function movePlacement(
  tx: Tx,
  entryId: EntryID,
  target: MoveTarget,
): { parentId: EntryID | null; date: DayKey } | null {
  if (target.kind === "day") return { parentId: null, date: localDayKey(target.date) };
  if (target.parentId === entryId) return null;
  if (descendantIds(tx, entryId).includes(target.parentId)) return null;
  const parent = row(tx, "entries", target.parentId);
  if (!parent) return null;
  return { parentId: parent.id, date: parent.date };
}

type NewEntry = {
  date: Date;
  content: Content;
  parentId: EntryID | null;
  /** Where among its siblings the entry goes; after them all when absent. */
  position?: SiblingPosition;
  /** Lets the editor show the entry under its final id before it is stored. */
  id?: EntryID;
};

/**
 * An entry split off another, under an id the editor chose so it can show the
 * row before it is stored. `parentId` is null for a sibling of the entry split,
 * or names what it nests under: that entry, or a part before this one.
 */
export type SplitPart = { id: EntryID; content: Content; parentId: EntryID | null };

/** What the entry split keeps: its text, and a task's status if the cut also makes it one. */
export type SplitKeep = { text: string; task: TaskStatus | null };

/** The list a dragged entry lands in: the top level of a day, or under another entry. */
export type MoveTarget = { kind: "day"; date: Date } | { kind: "child"; parentId: EntryID };

/**
 * The writes behind every entry edit. Each runs as one transaction, so a second
 * keystroke never computes its placement from rows the first is changing.
 */
export const entryMutators = {
  createEntry: (
    tx: Tx,
    { date, content, parentId, position = { kind: "end" }, id = newEntryID() }: NewEntry,
  ) => {
    // A child is filed with its parent, so a view's filings hold whole trees.
    const parent = parentId === null ? undefined : row(tx, "entries", parentId);
    const dateKey = parent?.date ?? localDayKey(date);
    const siblings = entriesInScope(tx, parentId, dateKey);
    const entry = makeEntry(content, dateKey, sortKeyFor(siblings, position), parentId, id);
    insert(tx, "entries", entry);
  },

  /**
   * Cuts an entry to what it keeps and files parts in order, in one
   * transaction, so the text it gave up is never lost between two writes: its
   * siblings right after it, parts nested under it ahead of the children it
   * has, and parts nested under another part as that part's children. Does
   * nothing if the entry is gone.
   */
  splitEntry: (tx: Tx, id: EntryID, keep: SplitKeep, parts: SplitPart[]) => {
    const entry = row(tx, "entries", id);
    if (!entry) return;
    const partsByParent = groupedBy(parts, (part) => part.parentId);
    const besides = partsByParent.get(null) ?? [];
    const siblings = entriesInScope(tx, entry.parentId, entry.date);
    const siblingKeys = sortKeysAfter(siblings, id, besides.length);
    if (!siblingKeys) return;
    const kept: Content =
      keep.task === null
        ? { ...entry, text: keep.text }
        : { kind: "task", text: keep.text, status: keep.task };
    writeContent(tx, entry, kept);

    const insertAll = (rows: SplitPart[], sortKeys: string[], parentId: EntryID | null) => {
      for (const [index, part] of rows.entries()) {
        const sortKey = sortKeys[index]!;
        insert(tx, "entries", makeEntry(part.content, entry.date, sortKey, parentId, part.id));
      }
    };
    insertAll(besides, siblingKeys, entry.parentId);
    for (const [parentId, children] of partsByParent) {
      if (parentId === null) continue;
      // Only the entry split has children already, which the new ones read ahead of.
      const firstChild =
        parentId === id ? childrenOf(tx, [id]).toSorted(compareEntries)[0] : undefined;
      const sortKeys = generateNKeysBetween(null, firstChild?.sortKey, children.length);
      insertAll(children, sortKeys, parentId);
    }
    // The new children must be on screen, the caret being in the last of them.
    if (partsByParent.has(id) && entry.collapsed) {
      tx.update("entries", id, { collapsed: false });
    }
  },

  /**
   * Appends text, the entry's own as last typed, to intoId's and deletes the
   * entry, in one transaction. Does nothing if intoId is gone. Children the
   * entry gained from another device meanwhile are left to show at the top
   * level; the editor never merges an entry that has any.
   */
  mergeEntry: (tx: Tx, id: EntryID, intoId: EntryID, text: string) => {
    const into = row(tx, "entries", intoId);
    if (!into) return;
    writeContent(tx, into, { ...into, text: into.text + text });
    tx.delete("entries", id);
  },

  /**
   * Sets the entry's text to text, as last typed, with nextId's after it, and
   * deletes nextId, in one transaction. Does nothing if either is gone.
   * Children nextId gained from another device meanwhile are left to show at
   * the top level, as `mergeEntry` leaves them.
   */
  mergeNextEntry: (tx: Tx, id: EntryID, nextId: EntryID, text: string) => {
    const entry = row(tx, "entries", id);
    const next = row(tx, "entries", nextId);
    if (!entry || !next) return;
    writeContent(tx, entry, { ...entry, text: text + next.text });
    tx.delete("entries", nextId);
  },

  /**
   * Applies edits in order to the content as stored at the time. They are data, since a mutator
   * runs in the database's worker, where a function from the page can't go.
   */
  updateEntry: (tx: Tx, id: EntryID, edits: readonly ContentEdit[]) => {
    const current = row(tx, "entries", id);
    if (current) writeContent(tx, current, edits.reduce<Content>(edited, current));
  },

  // Written alone, like content, so folding never overwrites an edit made elsewhere.
  setCollapsed: (tx: Tx, id: EntryID, collapsed: boolean) => {
    const current = row(tx, "entries", id);
    if (current && current.collapsed !== collapsed) {
      tx.update("entries", id, { collapsed });
    }
  },

  // Written alone, like folding, so pinning never overwrites an edit made elsewhere.
  /** Pins or unpins a root; a child is left alone, since only a root is pinned. */
  setPinned: (tx: Tx, id: EntryID, pinned: boolean) => {
    const current = row(tx, "entries", id);
    if (current && current.parentId === null && current.pinned !== pinned) {
      tx.update("entries", id, { pinned });
    }
  },

  /**
   * Deletes an entry its text was cleared from. One with children is kept,
   * empty, instead: clearing a row is too easy a slip to take its children with it.
   */
  deleteEmptyEntry: (tx: Tx, id: EntryID) => {
    const current = row(tx, "entries", id);
    if (!current) return;
    if (childrenOf(tx, [id]).length === 0) {
      tx.delete("entries", id);
      return;
    }
    writeContent(tx, current, { ...current, text: "" });
  },

  /**
   * Deletes an entry with no children. One that has gained children, perhaps
   * from another device, is left alone: there's no undo to bring them back.
   */
  deleteEntry: (tx: Tx, id: EntryID) => {
    if (childrenOf(tx, [id]).length > 0) return;
    tx.delete("entries", id);
  },

  /**
   * Deletes ids in one transaction. One with a child that isn't deleted with
   * it is left alone, as `deleteEntry` leaves it, and so are the entries above it.
   */
  deleteEntries: (tx: Tx, ids: EntryID[]) => {
    if (ids.length === 0) return;
    const selected = new Set(ids);
    const childIds = groupedBy(childrenOf(tx, ids), (child) => child.parentId);
    // An entry goes only if everything under it goes with it.
    const goes = new Map<EntryID, boolean>();
    const canGo = (id: EntryID): boolean => {
      const known = goes.get(id);
      if (known !== undefined) return known;
      // Set first, so two entries nested under each other can't recurse forever.
      goes.set(id, false);
      const children = childIds.get(id) ?? [];
      const all = children.every((child) => selected.has(child.id) && canGo(child.id));
      goes.set(id, all);
      return all;
    };
    for (const id of ids) {
      if (canGo(id)) tx.delete("entries", id);
    }
  },

  /** orderedIds is the target list as it reads after the drop, including the moving entry. */
  moveEntry: (tx: Tx, entryId: EntryID, target: MoveTarget, orderedIds: EntryID[]) => {
    // The moving entry is always one of the ids the drop reports.
    const stored = storedEntries(tx, orderedIds);
    const moving = stored.find((entry) => entry.id === entryId);
    if (!moving) return;
    const placement = movePlacement(tx, entryId, target);
    if (!placement) return;
    const { parentId, date } = placement;
    const pinned = pinnedAt(parentId, moving.pinned);
    const ordered = stored.filter(
      (entry) =>
        entry.id === entryId ||
        (entry.parentId === parentId && (parentId !== null || entry.date === date)),
    );
    const sortKey = sortKeyAt(ordered, entryId);
    if (!sortKey) return;
    const refiled = date !== moving.date;
    if (sortKey === moving.sortKey && parentId === moving.parentId && !refiled) return;
    tx.update("entries", entryId, { parentId, sortKey, date, pinned });
    if (refiled) refileDescendants(tx, entryId, date);
  },

  /**
   * Files a top-level entry, and its tree, last among the top-level entries of
   * date's day, which may not be on screen. Does nothing to a child, which is
   * filed with its root, or to an entry that is gone.
   */
  moveEntryToDay: (tx: Tx, id: EntryID, date: Date) => {
    const entry = row(tx, "entries", id);
    if (!entry || entry.parentId !== null) return;
    const dayKey = localDayKey(date);
    if (entry.date === dayKey) return;
    const siblings = entriesInScope(tx, null, dayKey);
    tx.update("entries", id, { date: dayKey, sortKey: appendSortKey(siblings) });
    refileDescendants(tx, id, dayKey);
  },

  /**
   * Nests an entry under the sibling above it. Like `outdentEntry`, resolves
   * to whether the entry moved: it doesn't if it, or the row it would move
   * beside, is gone.
   */
  indentEntry: (tx: Tx, id: EntryID) => {
    const entry = row(tx, "entries", id);
    if (!entry) return false;
    const siblings = entriesInScope(tx, entry.parentId, entry.date).sort(compareEntries);
    const index = siblings.findIndex((candidate) => candidate.id === id);
    const target = index > 0 ? siblings[index - 1] : undefined;
    if (!target) return false;
    const children = entriesInScope(tx, target.id, entry.date);
    tx.update("entries", id, {
      parentId: target.id,
      sortKey: appendSortKey(children),
      pinned: pinnedAt(target.id, entry.pinned),
    });
    // The entry joins the end of its new parent's children, which must be on screen.
    if (target.collapsed) tx.update("entries", target.id, { collapsed: false });
    return true;
  },

  /** Files a nested entry right after its parent, as its parent's sibling. */
  outdentEntry: (tx: Tx, id: EntryID) => {
    const entry = row(tx, "entries", id);
    const parent = entry?.parentId ? row(tx, "entries", entry.parentId) : undefined;
    if (!entry || !parent) return false;

    const newParentId = parent.parentId;
    const siblings = entriesInScope(tx, newParentId, entry.date)
      .filter((candidate) => candidate.id !== id)
      .sort(compareEntries);
    const parentIndex = siblings.findIndex((candidate) => candidate.id === parent.id);
    if (parentIndex === -1) return false;
    const sortKey = generateKeyBetween(parent.sortKey, siblings[parentIndex + 1]?.sortKey);
    // A nested entry is never pinned, even one pinned on another device
    // while it was nested, so it comes out unpinned.
    tx.update("entries", id, { parentId: newParentId, sortKey, pinned: false });
    return true;
  },
};

/** The entry writes as the page calls them: each a mutator, without its `tx`. */
export type EntryActions = Pick<NotebookDb["mutate"], keyof typeof entryMutators>;

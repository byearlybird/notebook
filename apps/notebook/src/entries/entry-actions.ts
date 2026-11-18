import type { Transaction } from "@byearlybird/starling-client";
import { absurd, localDayKey } from "@studio/utils";
import type { DayKey } from "@studio/utils";
import { generateKeyBetween, generateNKeysBetween } from "jittered-fractional-indexing";
import type { collections, NotebookSpace } from "../db";
import { compareEntries, pinnedAt, withContent } from "./entry-model";
import { newEntryID } from "./entry-schema";
import type { Content, SiblingPosition } from "./entry-model";
import type { Entry, EntryID, TaskStatus } from "./entry-schema";

type Tx = Transaction<typeof collections>;

/** Writes only the content fields, so an edit never overwrites another device's placement changes. */
async function writeContent(tx: Tx, entry: Entry, content: Content): Promise<void> {
  const { kind, text, status } = withContent(entry, content);
  await tx.update("entries", entry.id, { kind, text, status });
}

/** The entries whose parent is one of parentIds, which holds at least one. */
function childrenOf(tx: Tx, parentIds: EntryID[]): Promise<Entry[]> {
  // Every query scans the whole collection, so the parents share one.
  return tx.query("entries", { where: parentIds.map((parentId) => ({ parentId })) });
}

/** Every descendant id of id, at any depth, for a cascading delete. */
async function descendantIds(tx: Tx, id: EntryID): Promise<EntryID[]> {
  const ids: EntryID[] = [];
  const visited = new Set([id]);
  for (let level = [id]; level.length > 0;) {
    const children = await childrenOf(tx, level);
    level = children.map((child) => child.id).filter((childId) => !visited.has(childId));
    for (const childId of level) visited.add(childId);
    ids.push(...level);
  }
  return ids;
}

/** Nested entries are filed with their root, so the whole tree moves together. */
async function refileDescendants(tx: Tx, id: EntryID, date: DayKey): Promise<void> {
  for (const descendantId of await descendantIds(tx, id)) {
    await tx.update("entries", descendantId, { date });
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
async function storedEntries(tx: Tx, ids: EntryID[]): Promise<Entry[]> {
  const rows: Entry[] = [];
  for (const id of ids) {
    const row = await tx.get("entries", id);
    if (row) rows.push(row);
  }
  return rows;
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
async function entriesInScope(tx: Tx, parentId: EntryID | null, date: DayKey): Promise<Entry[]> {
  if (parentId !== null) return childrenOf(tx, [parentId]);
  return await tx.query("entries", {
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
async function movePlacement(
  tx: Tx,
  entryId: EntryID,
  target: MoveTarget,
): Promise<{ parentId: EntryID | null; date: DayKey } | null> {
  if (target.kind === "day") return { parentId: null, date: localDayKey(target.date) };
  if (target.parentId === entryId) return null;
  if ((await descendantIds(tx, entryId)).includes(target.parentId)) return null;
  const parent = await tx.get("entries", target.parentId);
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

export type EntryActions = {
  createEntry: (entry: NewEntry) => Promise<void>;
  /**
   * Cuts an entry to what it keeps and files parts in order, in one
   * transaction, so the text it gave up is never lost between two writes: its
   * siblings right after it, parts nested under it ahead of the children it
   * has, and parts nested under another part as that part's children. Does
   * nothing if the entry is gone.
   */
  splitEntry: (id: EntryID, keep: SplitKeep, parts: SplitPart[]) => Promise<void>;
  /**
   * Appends text, the entry's own as last typed, to intoId's and deletes the
   * entry, in one transaction. Does nothing if intoId is gone. Children the
   * entry gained from another device meanwhile are left to show at the top
   * level; the editor never merges an entry that has any.
   */
  mergeEntry: (id: EntryID, intoId: EntryID, text: string) => Promise<void>;
  /**
   * Sets the entry's text to text, as last typed, with nextId's after it, and
   * deletes nextId, in one transaction. Does nothing if either is gone.
   * Children nextId gained from another device meanwhile are left to show at
   * the top level, as `mergeEntry` leaves them.
   */
  mergeNextEntry: (id: EntryID, nextId: EntryID, text: string) => Promise<void>;
  updateEntry: (id: EntryID, transform: (content: Content) => Content) => Promise<void>;
  /**
   * Deletes an entry its text was cleared from. One with children is kept,
   * empty, instead: clearing a row is too easy a slip to take its children with it.
   */
  deleteEmptyEntry: (id: EntryID) => Promise<void>;
  /**
   * Deletes an entry with no children. One that has gained children, perhaps
   * from another device, is left alone: there's no undo to bring them back.
   */
  deleteEntry: (id: EntryID) => Promise<void>;
  /**
   * Deletes ids in one transaction. One with a child that isn't deleted with
   * it is left alone, as `deleteEntry` leaves it, and so are the entries above it.
   */
  deleteEntries: (ids: EntryID[]) => Promise<void>;
  setCollapsed: (id: EntryID, collapsed: boolean) => Promise<void>;
  /** Pins or unpins a root; a child is left alone, since only a root is pinned. */
  setPinned: (id: EntryID, pinned: boolean) => Promise<void>;
  /** orderedIds is the target list as it reads after the drop, including the moving entry. */
  moveEntry: (entryId: EntryID, target: MoveTarget, orderedIds: EntryID[]) => Promise<void>;
  /**
   * Files a top-level entry, and its tree, last among the top-level entries of
   * date's day, which may not be on screen. Does nothing to a child, which is
   * filed with its root, or to an entry that is gone.
   */
  moveEntryToDay: (id: EntryID, date: Date) => Promise<void>;
  /**
   * Nests an entry under the sibling above it. Like `outdentEntry`, resolves
   * to whether the entry moved: it doesn't if it, or the row it would move
   * beside, is gone.
   */
  indentEntry: (id: EntryID) => Promise<boolean>;
  /** Files a nested entry right after its parent, as its parent's sibling. */
  outdentEntry: (id: EntryID) => Promise<boolean>;
};

/**
 * The writes behind every entry edit. Each runs as one transaction, so a second
 * keystroke never computes its placement from rows the first is changing.
 */
export function createEntryActions(space: NotebookSpace): EntryActions {
  return {
    createEntry: ({ date, content, parentId, position = { kind: "end" }, id = newEntryID() }) =>
      space.transaction(async (tx) => {
        // A child is filed with its parent, so a view's filings hold whole trees.
        const parent = parentId === null ? undefined : await tx.get("entries", parentId);
        const dateKey = parent?.date ?? localDayKey(date);
        const siblings = await entriesInScope(tx, parentId, dateKey);
        const entry = makeEntry(content, dateKey, sortKeyFor(siblings, position), parentId, id);
        await tx.insert("entries", entry);
      }),

    splitEntry: (id, keep, parts) =>
      space.transaction(async (tx) => {
        const entry = await tx.get("entries", id);
        if (!entry) return;
        const partsByParent = groupedBy(parts, (part) => part.parentId);
        const besides = partsByParent.get(null) ?? [];
        const siblings = await entriesInScope(tx, entry.parentId, entry.date);
        const siblingKeys = sortKeysAfter(siblings, id, besides.length);
        if (!siblingKeys) return;
        const kept: Content =
          keep.task === null
            ? { ...entry, text: keep.text }
            : { kind: "task", text: keep.text, status: keep.task };
        await writeContent(tx, entry, kept);

        const insertAll = async (
          rows: SplitPart[],
          sortKeys: string[],
          parentId: EntryID | null,
        ) => {
          for (const [index, part] of rows.entries()) {
            const sortKey = sortKeys[index]!;
            await tx.insert(
              "entries",
              makeEntry(part.content, entry.date, sortKey, parentId, part.id),
            );
          }
        };
        await insertAll(besides, siblingKeys, entry.parentId);
        for (const [parentId, children] of partsByParent) {
          if (parentId === null) continue;
          // Only the entry split has children already, which the new ones read ahead of.
          const firstChild =
            parentId === id ? (await childrenOf(tx, [id])).toSorted(compareEntries)[0] : undefined;
          const sortKeys = generateNKeysBetween(null, firstChild?.sortKey, children.length);
          await insertAll(children, sortKeys, parentId);
        }
        // The new children must be on screen, the caret being in the last of them.
        if (partsByParent.has(id) && entry.collapsed) {
          await tx.update("entries", id, { collapsed: false });
        }
      }),

    mergeEntry: (id, intoId, text) =>
      space.transaction(async (tx) => {
        const into = await tx.get("entries", intoId);
        if (!into) return;
        await writeContent(tx, into, { ...into, text: into.text + text });
        await tx.delete("entries", id);
      }),

    mergeNextEntry: (id, nextId, text) =>
      space.transaction(async (tx) => {
        const entry = await tx.get("entries", id);
        const next = await tx.get("entries", nextId);
        if (!entry || !next) return;
        await writeContent(tx, entry, { ...entry, text: text + next.text });
        await tx.delete("entries", nextId);
      }),

    updateEntry: (id, transform) =>
      space.transaction(async (tx) => {
        const current = await tx.get("entries", id);
        if (current) await writeContent(tx, current, transform(current));
      }),

    // Written alone, like content, so folding never overwrites an edit made elsewhere.
    setCollapsed: (id, collapsed) =>
      space.transaction(async (tx) => {
        const current = await tx.get("entries", id);
        if (current && current.collapsed !== collapsed) {
          await tx.update("entries", id, { collapsed });
        }
      }),

    // Written alone, like folding, so pinning never overwrites an edit made elsewhere.
    setPinned: (id, pinned) =>
      space.transaction(async (tx) => {
        const current = await tx.get("entries", id);
        if (current && current.parentId === null && current.pinned !== pinned) {
          await tx.update("entries", id, { pinned });
        }
      }),

    deleteEmptyEntry: (id) =>
      space.transaction(async (tx) => {
        const current = await tx.get("entries", id);
        if (!current) return;
        if ((await childrenOf(tx, [id])).length === 0) {
          await tx.delete("entries", id);
          return;
        }
        await writeContent(tx, current, { ...current, text: "" });
      }),

    deleteEntry: (id) =>
      space.transaction(async (tx) => {
        if ((await childrenOf(tx, [id])).length > 0) return;
        await tx.delete("entries", id);
      }),

    deleteEntries: (ids) =>
      space.transaction(async (tx) => {
        if (ids.length === 0) return;
        const selected = new Set(ids);
        const childIds = groupedBy(await childrenOf(tx, ids), (child) => child.parentId);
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
          if (canGo(id)) await tx.delete("entries", id);
        }
      }),

    moveEntry: (entryId, target, orderedIds) =>
      space.transaction(async (tx) => {
        // The moving entry is always one of the ids the drop reports.
        const stored = await storedEntries(tx, orderedIds);
        const moving = stored.find((entry) => entry.id === entryId);
        if (!moving) return;
        const placement = await movePlacement(tx, entryId, target);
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
        await tx.update("entries", entryId, { parentId, sortKey, date, pinned });
        if (refiled) await refileDescendants(tx, entryId, date);
      }),

    moveEntryToDay: (id, date) =>
      space.transaction(async (tx) => {
        const entry = await tx.get("entries", id);
        if (!entry || entry.parentId !== null) return;
        const dayKey = localDayKey(date);
        if (entry.date === dayKey) return;
        const siblings = await entriesInScope(tx, null, dayKey);
        await tx.update("entries", id, { date: dayKey, sortKey: appendSortKey(siblings) });
        await refileDescendants(tx, id, dayKey);
      }),

    indentEntry: (id) =>
      space.transaction(async (tx) => {
        const entry = await tx.get("entries", id);
        if (!entry) return false;
        const siblings = (await entriesInScope(tx, entry.parentId, entry.date)).sort(
          compareEntries,
        );
        const index = siblings.findIndex((candidate) => candidate.id === id);
        const target = index > 0 ? siblings[index - 1] : undefined;
        if (!target) return false;
        const children = await entriesInScope(tx, target.id, entry.date);
        await tx.update("entries", id, {
          parentId: target.id,
          sortKey: appendSortKey(children),
          pinned: pinnedAt(target.id, entry.pinned),
        });
        // The entry joins the end of its new parent's children, which must be on screen.
        if (target.collapsed) await tx.update("entries", target.id, { collapsed: false });
        return true;
      }),

    outdentEntry: (id) =>
      space.transaction(async (tx) => {
        const entry = await tx.get("entries", id);
        const parent = entry?.parentId ? await tx.get("entries", entry.parentId) : undefined;
        if (!entry || !parent) return false;

        const newParentId = parent.parentId;
        const siblings = (await entriesInScope(tx, newParentId, entry.date))
          .filter((candidate) => candidate.id !== id)
          .sort(compareEntries);
        const parentIndex = siblings.findIndex((candidate) => candidate.id === parent.id);
        if (parentIndex === -1) return false;
        // Just after its old parent.
        const sortKey = generateKeyBetween(parent.sortKey, siblings[parentIndex + 1]?.sortKey);
        // A nested entry is never pinned, even one pinned on another device
        // while it was nested, so it comes out unpinned.
        await tx.update("entries", id, { parentId: newParentId, sortKey, pinned: false });
        return true;
      }),
  };
}

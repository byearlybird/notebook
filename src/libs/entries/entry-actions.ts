import { generateKeyBetween, generateNKeysBetween } from "jittered-fractional-indexing";
import type { Tx } from "@byearlybird/starling-db";
import { absurd } from "../../utils/result";
import { localDayKey } from "../../utils/date";
import type { DayKey } from "../../utils/date";
import { recordsIn } from "../collections";
import type { Actions } from "../actions";
import { compareEntries, edited, pinnedAt, withContent } from "./entry-model";
import type { Content, ContentEdit, SiblingPosition } from "./entry-model";
import { indentedPlace, outdentedPlace } from "./entry-nesting";
import type { FindPlace } from "./entry-nesting";
import type { Entry, EntryCollections, EntryID, TaskStatus } from "./entry-schema";
import type { SplitText } from "./entry-paste";
import { joinText, NO_TEXT, textOf } from "./rich-text";
import type { RichText } from "./rich-text";

type EntryTx = Tx<EntryCollections>;

const { insert, row, rows } = recordsIn<EntryCollections>();

/** Writes only the content fields, so an edit never overwrites another device's placement changes. */
function writeContent(tx: EntryTx, entry: Entry, content: Content): void {
  const next = withContent(entry, content);
  const { text, pieces } = next;
  // An entry never formatted doesn't gain the field.
  const written = pieces || entry.pieces ? { text, pieces: pieces ?? null } : { text };
  tx.update(
    "entries",
    entry.id,
    next.kind === "task"
      ? { ...written, kind: "task", status: next.status }
      : { ...written, kind: "note", status: null },
  );
}

/** A child moves only with its root, so moving one by itself does nothing. */
function moveToDay(tx: EntryTx, ids: EntryID[], date: Date): void {
  const dayKey = localDayKey(date);
  // Read once: reading a day decrypts everything on it.
  const siblings = entriesInScope(tx, null, dayKey);
  for (const id of ids) {
    const entry = row(tx, "entries", id);
    if (!entry || entry.parentId !== null || entry.date === dayKey) continue;
    const moved = { date: dayKey, sortKey: appendSortKey(siblings) };
    tx.update("entries", id, moved);
    siblings.push({ ...entry, ...moved });
    refileDescendants(tx, id, dayKey);
  }
}

/** parentIds must hold at least one. */
function childrenOf(tx: EntryTx, parentIds: EntryID[]): Entry[] {
  return rows(tx, "entries", { where: { parentId: { in: parentIds } } });
}

function descendantIds(tx: EntryTx, id: EntryID): EntryID[] {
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

function refileDescendants(tx: EntryTx, id: EntryID, date: DayKey): void {
  for (const descendantId of descendantIds(tx, id)) {
    tx.update("entries", descendantId, { date });
  }
}

function storedEntries(tx: EntryTx, ids: EntryID[]): Entry[] {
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

function entriesInScope(tx: EntryTx, parentId: EntryID | null, date: DayKey): Entry[] {
  if (parentId !== null) return childrenOf(tx, [parentId]);
  return rows(tx, "entries", {
    where: { date, parentId: null },
  });
}

function appendSortKey(entries: Entry[]): string {
  const last = entries.toSorted(compareEntries).at(-1);
  return generateKeyBetween(last?.sortKey, null);
}

function sortKeysAfter(siblings: Entry[], after: EntryID, count: number): string[] | null {
  const ordered = siblings.toSorted(compareEntries);
  const index = ordered.findIndex((entry) => entry.id === after);
  if (index === -1) return null;
  return generateNKeysBetween(ordered[index]!.sortKey, ordered[index + 1]?.sortKey, count);
}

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
 * An entry can't move under itself or its own descendants, which would cut the tree off from its
 * root.
 */
function movePlacement(
  tx: EntryTx,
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

/** Returns whether the entry moved. */
function placeEntry(tx: EntryTx, id: EntryID, findPlace: FindPlace): boolean {
  const entry = row(tx, "entries", id);
  const place = findPlace(
    {
      entry: (entryId) => row(tx, "entries", entryId),
      siblings: (parentId, date) => entriesInScope(tx, parentId, date),
    },
    id,
  );
  if (!entry || !place) return false;
  const { parentId, position } = place;
  const sortKey = sortKeyFor(entriesInScope(tx, parentId, entry.date), position);
  // A nested entry is never pinned, even one pinned on another device while it was nested, so it
  // comes out unpinned too.
  tx.update("entries", id, { parentId, sortKey, pinned: false });
  if (position.kind === "end" && parentId !== null && row(tx, "entries", parentId)?.collapsed) {
    tx.update("entries", parentId, { collapsed: false });
  }
  return true;
}

type NewEntry = {
  date: Date;
  content: Content;
  parentId: EntryID | null;
  position?: SiblingPosition;
  id?: EntryID;
};

export type SplitPart = { id: EntryID; content: Content; parentId: EntryID | null };

export type MoveTarget = { kind: "day"; date: Date } | { kind: "child"; parentId: EntryID };

/**
 * Each runs as one transaction, so a second keystroke never computes its placement from rows the
 * first is changing.
 */
export const entryMutators = {
  createEntry: (
    tx: EntryTx,
    { date, content, parentId, position = { kind: "end" }, id = crypto.randomUUID() }: NewEntry,
  ) => {
    const parent = parentId === null ? undefined : row(tx, "entries", parentId);
    const dateKey = parent?.date ?? localDayKey(date);
    const siblings = entriesInScope(tx, parentId, dateKey);
    const entry = makeEntry(content, dateKey, sortKeyFor(siblings, position), parentId, id);
    insert(tx, "entries", entry);
  },

  splitEntry: (tx: EntryTx, id: EntryID, keep: SplitText, parts: SplitPart[]) => {
    const entry = row(tx, "entries", id);
    if (!entry) return;
    const partsByParent = Map.groupBy(parts, (part) => part.parentId);
    const besides = partsByParent.get(null) ?? [];
    const siblings = entriesInScope(tx, entry.parentId, entry.date);
    const siblingKeys = sortKeysAfter(siblings, id, besides.length);
    if (!siblingKeys) return;
    const kept: Content =
      keep.task === null
        ? { ...entry, ...textOf(keep) }
        : { kind: "task", ...textOf(keep), status: keep.task };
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
      const firstChild =
        parentId === id ? childrenOf(tx, [id]).toSorted(compareEntries)[0] : undefined;
      const sortKeys = generateNKeysBetween(null, firstChild?.sortKey, children.length);
      insertAll(children, sortKeys, parentId);
    }
    if (partsByParent.has(id) && entry.collapsed) {
      tx.update("entries", id, { collapsed: false });
    }
  },

  /** Children the entry gained from another device meanwhile are left to show at the top level. */
  mergeEntry: (tx: EntryTx, id: EntryID, intoId: EntryID, text: RichText) => {
    const into = row(tx, "entries", intoId);
    if (!into) return;
    writeContent(tx, into, { ...into, ...joinText(into, text) });
    tx.delete("entries", id);
  },

  mergeNextEntry: (tx: EntryTx, id: EntryID, nextId: EntryID, text: RichText) => {
    const entry = row(tx, "entries", id);
    const next = row(tx, "entries", nextId);
    if (!entry || !next) return;
    writeContent(tx, entry, { ...entry, ...joinText(text, next) });
    tx.delete("entries", nextId);
  },

  /**
   * Edits are data because a mutator runs in the database's worker, where a function from the page
   * can't go.
   */
  updateEntry: (tx: EntryTx, id: EntryID, edits: readonly ContentEdit[]) => {
    const current = row(tx, "entries", id);
    if (current) writeContent(tx, current, edits.reduce<Content>(edited, current));
  },

  setCollapsed: (tx: EntryTx, id: EntryID, collapsed: boolean) => {
    const current = row(tx, "entries", id);
    if (current && current.collapsed !== collapsed) {
      tx.update("entries", id, { collapsed });
    }
  },

  setPinned: (tx: EntryTx, ids: EntryID[], pinned: boolean) => {
    for (const entry of storedEntries(tx, ids)) {
      if (entry.parentId === null && entry.pinned !== pinned) {
        tx.update("entries", entry.id, { pinned });
      }
    }
  },

  setStatuses: (tx: EntryTx, ids: EntryID[], status: TaskStatus) => {
    for (const entry of storedEntries(tx, ids)) {
      writeContent(tx, entry, edited(entry, { kind: "setStatus", status }));
    }
  },

  /**
   * One with children is kept, empty: clearing a row is too easy a slip to take its children with
   * it.
   */
  deleteEmptyEntry: (tx: EntryTx, id: EntryID) => {
    const current = row(tx, "entries", id);
    if (!current) return;
    if (childrenOf(tx, [id]).length === 0) {
      tx.delete("entries", id);
      return;
    }
    writeContent(tx, current, { ...current, ...NO_TEXT });
  },

  /**
   * One that has gained children, perhaps from another device, is left alone: they were never shown
   * to whoever deletes it.
   */
  deleteEntry: (tx: EntryTx, id: EntryID) => {
    if (childrenOf(tx, [id]).length > 0) return;
    tx.delete("entries", id);
  },

  deleteEntries: (tx: EntryTx, ids: EntryID[]) => {
    if (ids.length === 0) return;
    const selected = new Set(ids);
    const childIds = Map.groupBy(childrenOf(tx, ids), (child) => child.parentId);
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
  moveEntry: (tx: EntryTx, entryId: EntryID, target: MoveTarget, orderedIds: EntryID[]) => {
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

  /** Swaps an entry with the sibling above (-1) or below it (1). At the end of its list it stays. */
  reorderEntry: (tx: EntryTx, id: EntryID, direction: 1 | -1) => {
    const entry = row(tx, "entries", id);
    if (!entry) return;
    const ordered = entriesInScope(tx, entry.parentId, entry.date).toSorted(compareEntries);
    const index = ordered.findIndex((sibling) => sibling.id === id);
    const neighbour = ordered[index + direction];
    if (!neighbour) return;
    const swapped = ordered.with(index, neighbour).with(index + direction, entry);
    const sortKey = sortKeyAt(swapped, id);
    if (sortKey) tx.update("entries", id, { sortKey });
  },

  moveEntryToDay: (tx: EntryTx, id: EntryID, date: Date) => moveToDay(tx, [id], date),

  moveEntriesToDay: (tx: EntryTx, ids: EntryID[], date: Date) => moveToDay(tx, ids, date),

  indentEntry: (tx: EntryTx, id: EntryID) => placeEntry(tx, id, indentedPlace),

  outdentEntry: (tx: EntryTx, id: EntryID) => placeEntry(tx, id, outdentedPlace),

  /** Placed in the order given, each seeing the ones before it already moved. */
  nestEntries: (tx: EntryTx, ids: EntryID[], direction: "in" | "out") => {
    const findPlace = direction === "in" ? indentedPlace : outdentedPlace;
    for (const id of ids) placeEntry(tx, id, findPlace);
  },
};

export type EntryActions = Actions<typeof entryMutators>;

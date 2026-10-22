import type { Transaction } from "@byearlybird/starling-client";
import { localDayKey, startOfWeek } from "@studio/utils";
import { generateKeyBetween, generateNKeysBetween } from "jittered-fractional-indexing";
import { wholeEntries, type collections, type NotebookSpace } from "../db.ts";
import { compareEntries, withContent } from "./entry-model.ts";
import { newEntryID } from "./entry-schema.ts";
import type { Content, SiblingPosition } from "./entry-model.ts";
import type { Entry, EntryID, EntryPeriod } from "./entry-schema.ts";

type Tx = Transaction<typeof collections>;

/** Writes only the content fields, so an edit never overwrites another device's placement changes. */
async function writeContent(tx: Tx, entry: Entry, content: Content): Promise<void> {
  const { kind, text, status } = withContent(entry, content);
  await tx.update("entries", entry.id, { kind, text, status });
}

/** The entries whose parent is one of parentIds. */
async function childrenOf(tx: Tx, parentIds: EntryID[]): Promise<Entry[]> {
  if (parentIds.length === 0) return [];
  return wholeEntries(
    await tx.query("entries", {
      filter: (q) => q.or(...parentIds.map((parentId) => q.eq("parentId", parentId))),
    }),
  );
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

/** The stored entries behind ids, in order, skipping any that no longer exist. */
async function storedEntries(tx: Tx, ids: EntryID[]): Promise<Entry[]> {
  const rows: Entry[] = [];
  for (const id of ids) {
    const row = await tx.get("entries", id);
    if (row) rows.push(row);
  }
  return rows;
}

/** A week's entries are all filed under the day that week starts on. */
export function planDate(date: Date, period: EntryPeriod): Date {
  return period === "week" ? startOfWeek(date) : date;
}

function makeEntry(
  content: Content,
  date: string,
  period: EntryPeriod,
  sortKey: string,
  parentId: EntryID | null,
  id: EntryID,
): Entry {
  return withContent(
    { id, createdAt: new Date().toISOString(), date, period, sortKey, parentId, collapsed: false },
    content,
  );
}

/** The entries whose fractional ranks can be compared directly. */
async function entriesInScope(
  tx: Tx,
  parentId: EntryID | null,
  date: string,
  period: EntryPeriod,
): Promise<Entry[]> {
  if (parentId !== null) return childrenOf(tx, [parentId]);
  return wholeEntries(
    await tx.query("entries", {
      filter: (q) => q.and(q.eq("period", period), q.eq("date", date), q.eq("parentId", null)),
    }),
  );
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
  return generateNKeysBetween(ordered[index].sortKey, ordered[index + 1]?.sortKey, count);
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
): Promise<{ parentId: EntryID | null; date: string; period: EntryPeriod } | null> {
  if (target.kind === "root") {
    return { parentId: null, date: localDayKey(target.date), period: target.period };
  }
  if (target.parentId === entryId) return null;
  if ((await descendantIds(tx, entryId)).includes(target.parentId)) return null;
  const parent = await tx.get("entries", target.parentId);
  if (!parent) return null;
  return { parentId: parent.id, date: parent.date, period: parent.period };
}

export type NewEntry = {
  date: Date;
  content: Content;
  parentId: EntryID | null;
  /** Where among its siblings the entry goes; after them all when absent. */
  position?: SiblingPosition;
  period?: EntryPeriod;
  /** Lets the editor show the entry under its final id before it is stored. */
  id?: EntryID;
};

/** An entry split off another, under an id the editor chose so it can show the row before it is stored. */
export type SplitPart = { id: EntryID; content: Content };

/** The list a dragged entry lands in: the top level of a day or week, or under another entry. */
export type MoveTarget =
  | { kind: "root"; date: Date; period: EntryPeriod }
  | { kind: "child"; parentId: EntryID };

export type EntryActions = {
  createEntry: (entry: NewEntry) => Promise<void>;
  /**
   * Appends entries under parentId, in order, in one transaction, so a
   * failure leaves none of them behind. Does nothing if the parent is gone.
   */
  appendChildren: (parentId: EntryID, contents: Content[]) => Promise<void>;
  /**
   * Cuts an entry's text to keepText and files parts right after it, in
   * order, as its siblings, in one transaction, so the text it gave up is never
   * lost between two writes. Does nothing if the entry is gone.
   */
  splitEntry: (id: EntryID, keepText: string, parts: SplitPart[]) => Promise<void>;
  /**
   * Appends text, the entry's own as last typed, to intoId's and deletes the
   * entry, in one transaction. Does nothing if intoId is gone. Children the
   * entry gained from another device meanwhile are left to show at the top
   * level; the editor never merges an entry that has any.
   */
  mergeEntry: (id: EntryID, intoId: EntryID, text: string) => Promise<void>;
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
  setCollapsed: (id: EntryID, collapsed: boolean) => Promise<void>;
  /** orderedIds is the target list as it reads after the drop, including the moving entry. */
  moveEntry: (entryId: EntryID, target: MoveTarget, orderedIds: EntryID[]) => Promise<void>;
  indentEntry: (id: EntryID) => Promise<void>;
  outdentEntry: (id: EntryID) => Promise<void>;
};

/**
 * The writes behind every entry edit. Each runs as one transaction, so a second
 * keystroke never computes its placement from rows the first is changing.
 */
export function createEntryActions(space: NotebookSpace): EntryActions {
  const mutate = (operation: (tx: Tx) => Promise<void>) => space.transaction(operation);

  return {
    createEntry: ({
      date,
      content,
      parentId,
      position = { kind: "end" },
      period = "day",
      id = newEntryID(),
    }) =>
      mutate(async (tx) => {
        // A child is filed with its parent, so a view's filings hold whole trees.
        const parent = parentId === null ? undefined : await tx.get("entries", parentId);
        const dateKey = parent?.date ?? localDayKey(planDate(date, period));
        const filedPeriod = parent?.period ?? period;
        const siblings = await entriesInScope(tx, parentId, dateKey, filedPeriod);
        const entry = makeEntry(
          content,
          dateKey,
          filedPeriod,
          sortKeyFor(siblings, position),
          parentId,
          id,
        );
        await tx.insert("entries", entry);
      }),

    appendChildren: (parentId, contents) =>
      mutate(async (tx) => {
        const parent = await tx.get("entries", parentId);
        if (!parent) return;
        // A child is filed with its parent, so a view's filings hold whole trees.
        let sortKey = appendSortKey(await childrenOf(tx, [parentId]));
        for (const content of contents) {
          await tx.insert(
            "entries",
            makeEntry(content, parent.date, parent.period, sortKey, parentId, newEntryID()),
          );
          sortKey = generateKeyBetween(sortKey, null);
        }
      }),

    splitEntry: (id, keepText, parts) =>
      mutate(async (tx) => {
        const entry = await tx.get("entries", id);
        if (!entry) return;
        const siblings = await entriesInScope(tx, entry.parentId, entry.date, entry.period);
        const sortKeys = sortKeysAfter(siblings, id, parts.length);
        if (!sortKeys) return;
        await writeContent(tx, entry, { ...entry, text: keepText });
        for (const [index, part] of parts.entries()) {
          const sortKey = sortKeys[index];
          await tx.insert(
            "entries",
            makeEntry(part.content, entry.date, entry.period, sortKey, entry.parentId, part.id),
          );
        }
      }),

    mergeEntry: (id, intoId, text) =>
      mutate(async (tx) => {
        const into = await tx.get("entries", intoId);
        if (!into) return;
        await writeContent(tx, into, { ...into, text: into.text + text });
        await tx.delete("entries", id);
      }),

    updateEntry: (id, transform) =>
      mutate(async (tx) => {
        const current = await tx.get("entries", id);
        if (current) await writeContent(tx, current, transform(current));
      }),

    // Written alone, like content, so folding never overwrites an edit made elsewhere.
    setCollapsed: (id, collapsed) =>
      mutate(async (tx) => {
        const current = await tx.get("entries", id);
        if (current && current.collapsed !== collapsed) {
          await tx.update("entries", id, { collapsed });
        }
      }),

    deleteEmptyEntry: (id) =>
      mutate(async (tx) => {
        const current = await tx.get("entries", id);
        if (!current) return;
        if ((await childrenOf(tx, [id])).length === 0) {
          await tx.delete("entries", id);
          return;
        }
        await writeContent(tx, current, { ...current, text: "" });
      }),

    deleteEntry: (id) =>
      mutate(async (tx) => {
        if ((await childrenOf(tx, [id])).length > 0) return;
        await tx.delete("entries", id);
      }),

    moveEntry: (entryId, target, orderedIds) =>
      mutate(async (tx) => {
        // The moving entry is always one of the ids the drop reports.
        const stored = await storedEntries(tx, orderedIds);
        const moving = stored.find((entry) => entry.id === entryId);
        if (!moving) return;
        const placement = await movePlacement(tx, entryId, target);
        if (!placement) return;
        const { parentId, date, period } = placement;
        const ordered = stored.filter(
          (entry) =>
            entry.id === entryId ||
            (entry.parentId === parentId &&
              (parentId !== null || (entry.date === date && entry.period === period))),
        );
        const sortKey = sortKeyAt(ordered, entryId);
        if (!sortKey) return;
        const refiled = date !== moving.date || period !== moving.period;
        if (sortKey === moving.sortKey && parentId === moving.parentId && !refiled) return;
        await tx.update("entries", entryId, { parentId, sortKey, date, period });
        // Nested entries are filed with their root, so the whole tree moves together.
        if (refiled) {
          for (const id of await descendantIds(tx, entryId)) {
            await tx.update("entries", id, { date, period });
          }
        }
      }),

    indentEntry: (id) =>
      mutate(async (tx) => {
        const entry = await tx.get("entries", id);
        if (!entry) return;
        const siblings = (await entriesInScope(tx, entry.parentId, entry.date, entry.period)).sort(
          compareEntries,
        );
        const index = siblings.findIndex((candidate) => candidate.id === id);
        const target = index > 0 ? siblings[index - 1] : undefined;
        if (!target) return;
        const children = await entriesInScope(tx, target.id, entry.date, entry.period);
        await tx.update("entries", id, { parentId: target.id, sortKey: appendSortKey(children) });
        // The entry joins the end of its new parent's children, which must be on screen.
        if (target.collapsed) await tx.update("entries", target.id, { collapsed: false });
      }),

    outdentEntry: (id) =>
      mutate(async (tx) => {
        const entry = await tx.get("entries", id);
        const parent = entry?.parentId ? await tx.get("entries", entry.parentId) : undefined;
        if (!entry || !parent) return;

        const newParentId = parent.parentId;
        const siblings = (await entriesInScope(tx, newParentId, entry.date, entry.period))
          .filter((candidate) => candidate.id !== id)
          .sort(compareEntries);
        const parentIndex = siblings.findIndex((candidate) => candidate.id === parent.id);
        if (parentIndex === -1) return;
        const ordered = [
          ...siblings.slice(0, parentIndex + 1),
          entry,
          ...siblings.slice(parentIndex + 1),
        ];
        const sortKey = sortKeyAt(ordered, id);
        if (!sortKey) return;
        await tx.update("entries", id, { parentId: newParentId, sortKey });
      }),
  };
}

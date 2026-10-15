import type { Transaction } from "@byearlybird/starling-client";
import { localDayKey, startOfWeek } from "@studio/utils";
import { generateKeyBetween } from "jittered-fractional-indexing";
import { wholeEntries, type collections, type NotebookSpace } from "../db.ts";
import { compareEntries, withContent } from "./entry-model.ts";
import { entrySchema } from "./entry-schema.ts";
import type { Content, Entry, EntryPeriod } from "./entry-model.ts";

type Tx = Transaction<typeof collections>;

/** Writes only the content fields, so an edit never overwrites another device's placement changes. */
async function writeContent(tx: Tx, entry: Entry, content: Content): Promise<void> {
  const { type, text, status } = withContent(entry, content);
  await tx.update("entries", entry.id, { type, text, status });
}

/** The entries whose parent is one of parentIds. */
async function childrenOf(tx: Tx, parentIds: string[]): Promise<Entry[]> {
  if (parentIds.length === 0) return [];
  return wholeEntries(
    await tx.query("entries", {
      filter: (q) => q.or(...parentIds.map((parentId) => q.eq("parentId", parentId))),
    }),
  );
}

/** Every descendant id of id, at any depth, for a cascading delete. */
async function descendantIds(tx: Tx, id: string): Promise<string[]> {
  const ids: string[] = [];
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
async function storedEntries(tx: Tx, ids: string[]): Promise<Entry[]> {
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
  parentId: string | null,
  id: string,
): Entry {
  return {
    ...content,
    id,
    createdAt: new Date().toISOString(),
    date,
    period,
    sortKey,
    parentId,
  };
}

/** The entries whose fractional ranks can be compared directly. */
async function entriesInScope(
  tx: Tx,
  parentId: string | null,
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

function sortKeyAt(ordered: Entry[], entryId: string): string | null {
  const index = ordered.findIndex((entry) => entry.id === entryId);
  if (index === -1) return null;
  return generateKeyBetween(ordered[index - 1]?.sortKey, ordered[index + 1]?.sortKey);
}

export type EntryActions = {
  createEntry: (
    date: Date,
    content: Content,
    parentId: string | null,
    period?: EntryPeriod,
    /** Lets the editor show the entry under its final id before it is stored. */
    id?: string,
  ) => Promise<void>;
  saveEntry: (entry: Entry) => Promise<void>;
  updateEntry: (id: string, transform: (content: Content) => Content) => Promise<void>;
  deleteEntry: (id: string) => Promise<void>;
  moveEntry: (
    entryId: string,
    targetDate: Date,
    orderedIds: string[],
    targetPeriod: EntryPeriod,
  ) => Promise<void>;
  indentEntry: (id: string) => Promise<void>;
  outdentEntry: (id: string) => Promise<void>;
  reorderSiblings: (parentId: string, entryId: string, orderedIds: string[]) => Promise<void>;
};

/**
 * The writes behind every entry edit. Each runs as one transaction, so a second
 * keystroke never computes its placement from rows the first is changing.
 */
export function createEntryActions(space: NotebookSpace): EntryActions {
  const mutate = (operation: (tx: Tx) => Promise<void>) => space.transaction(operation);

  return {
    createEntry: (date, content, parentId, period = "day", id = crypto.randomUUID()) =>
      mutate(async (tx) => {
        // A child is filed with its parent, so a view's filings hold whole trees.
        const parent = parentId === null ? undefined : await tx.get("entries", parentId);
        const dateKey = parent?.date ?? localDayKey(planDate(date, period));
        const filedPeriod = parent?.period ?? period;
        const entry = makeEntry(
          content,
          dateKey,
          filedPeriod,
          appendSortKey(await entriesInScope(tx, parentId, dateKey, filedPeriod)),
          parentId,
          id,
        );
        // Records aren't validated on write, and parsing strips view-only keys,
        // such as a tree node's children, before they persist.
        await tx.insert("entries", entrySchema.parse(entry));
      }),

    saveEntry: (entry) =>
      mutate(async (tx) => {
        const current = await tx.get("entries", entry.id);
        if (current) await writeContent(tx, current, entry);
      }),

    updateEntry: (id, transform) =>
      mutate(async (tx) => {
        const current = await tx.get("entries", id);
        if (current) await writeContent(tx, current, transform(current));
      }),

    deleteEntry: (id) =>
      mutate(async (tx) => {
        for (const entryId of [id, ...(await descendantIds(tx, id))]) {
          await tx.delete("entries", entryId);
        }
      }),

    moveEntry: (entryId, targetDate, orderedIds, targetPeriod) =>
      mutate(async (tx) => {
        // The moving entry is always one of the ids the drop reports.
        const stored = await storedEntries(tx, orderedIds);
        const moving = stored.find((entry) => entry.id === entryId);
        if (!moving) return;
        const date = localDayKey(targetDate);
        const period = targetPeriod;
        const ordered = stored.filter(
          (entry) =>
            entry.id === entryId ||
            (entry.parentId === null && entry.date === date && entry.period === period),
        );
        const sortKey = sortKeyAt(ordered, entryId);
        if (!sortKey) return;
        const refiled = date !== moving.date || period !== moving.period;
        if (sortKey === moving.sortKey && !refiled) return;
        await tx.update("entries", entryId, { sortKey, date, period });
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

    reorderSiblings: (parentId, entryId, orderedIds) =>
      mutate(async (tx) => {
        const stored = await storedEntries(tx, orderedIds);
        const ordered = stored.filter((entry) => entry.parentId === parentId);
        const entry = stored.find((candidate) => candidate.id === entryId);
        const sortKey = sortKeyAt(ordered, entryId);
        if (entry && sortKey && sortKey !== entry.sortKey) {
          await tx.update("entries", entryId, { sortKey });
        }
      }),
  };
}

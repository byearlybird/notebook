import { localDayKey, startOfWeek } from "@studio/utils";
import { generateKeyBetween } from "jittered-fractional-indexing";
import { database } from "../db.ts";
import { compareEntries, withContent } from "./entry-model.ts";
import { entrySchema } from "./entry-schema.ts";
import type { Content, Entry, EntryPeriod } from "./entry-model.ts";

/**
 * Runs a read-then-write against the stored entries as one transaction, so a
 * second keystroke never computes its placement from rows the first is changing.
 */
function mutate(operation: () => Promise<void>): Promise<void> {
  return database.transaction("rw", database.entries, operation);
}

/** Writes only the content fields, so an edit never overwrites another tab's placement changes. */
async function writeContent(entry: Entry, content: Content): Promise<void> {
  const { type, text, status } = withContent(entry, content);
  await database.entries.update(entry.id, { type, text, status });
}

/** Every descendant id of id, at any depth, for a cascading delete. */
async function descendantIds(id: string): Promise<string[]> {
  const ids: string[] = [];
  const visited = new Set([id]);
  for (let level = [id]; level.length > 0;) {
    const children = await database.entries.where("parentId").anyOf(level).primaryKeys();
    level = children.filter((childId) => !visited.has(childId));
    for (const childId of level) visited.add(childId);
    ids.push(...level);
  }
  return ids;
}

/** The stored entries behind ids, in order, skipping any that no longer exist. */
async function storedEntries(ids: string[]): Promise<Entry[]> {
  const rows = await database.entries.bulkGet(ids);
  return rows.filter((row) => row !== undefined);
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
  parentId: string | null,
  date: string,
  period: EntryPeriod,
): Promise<Entry[]> {
  if (parentId !== null) return database.entries.where("parentId").equals(parentId).toArray();
  // Nested entries carry a date and period too, so the roots are picked out of the filing.
  const filed = await database.entries.where("[period+date]").equals([period, date]).toArray();
  return filed.filter((entry) => entry.parentId === null);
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

export const entryActions: EntryActions = {
  createEntry: (date, content, parentId, period = "day", id = crypto.randomUUID()) =>
    mutate(async () => {
      // A child is filed with its parent, so a view's filings hold whole trees.
      const parent = parentId === null ? undefined : await database.entries.get(parentId);
      const dateKey = parent?.date ?? localDayKey(planDate(date, period));
      const filedPeriod = parent?.period ?? period;
      const entry = makeEntry(
        content,
        dateKey,
        filedPeriod,
        appendSortKey(await entriesInScope(parentId, dateKey, filedPeriod)),
        parentId,
        id,
      );
      // Parsing strips view-only keys, such as a tree node's children, before they persist.
      await database.entries.add(entrySchema.parse(entry));
    }),

  saveEntry: (entry) =>
    mutate(async () => {
      const current = await database.entries.get(entry.id);
      if (current) await writeContent(current, entry);
    }),

  updateEntry: (id, transform) =>
    mutate(async () => {
      const current = await database.entries.get(id);
      if (current) await writeContent(current, transform(current));
    }),

  deleteEntry: (id) =>
    mutate(async () => {
      await database.entries.bulkDelete([id, ...(await descendantIds(id))]);
    }),

  moveEntry: (entryId, targetDate, orderedIds, targetPeriod) =>
    mutate(async () => {
      // The moving entry is always one of the ids the drop reports.
      const stored = await storedEntries(orderedIds);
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
      await database.entries.update(entryId, { sortKey, date, period });
      // Nested entries are filed with their root, so the whole tree moves together.
      if (refiled) {
        const ids = await descendantIds(entryId);
        await database.entries.bulkUpdate(ids.map((key) => ({ key, changes: { date, period } })));
      }
    }),

  indentEntry: (id) =>
    mutate(async () => {
      const entry = await database.entries.get(id);
      if (!entry) return;
      const siblings = (await entriesInScope(entry.parentId, entry.date, entry.period)).sort(
        compareEntries,
      );
      const index = siblings.findIndex((candidate) => candidate.id === id);
      const target = index > 0 ? siblings[index - 1] : undefined;
      if (!target) return;
      const children = await entriesInScope(target.id, entry.date, entry.period);
      await database.entries.update(id, { parentId: target.id, sortKey: appendSortKey(children) });
    }),

  outdentEntry: (id) =>
    mutate(async () => {
      const entry = await database.entries.get(id);
      const parent = entry?.parentId ? await database.entries.get(entry.parentId) : undefined;
      if (!entry || !parent) return;

      const newParentId = parent.parentId;
      const siblings = (await entriesInScope(newParentId, entry.date, entry.period))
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
      await database.entries.update(id, { parentId: newParentId, sortKey });
    }),

  reorderSiblings: (parentId, entryId, orderedIds) =>
    mutate(async () => {
      const stored = await storedEntries(orderedIds);
      const ordered = stored.filter((entry) => entry.parentId === parentId);
      const entry = stored.find((candidate) => candidate.id === entryId);
      const sortKey = sortKeyAt(ordered, entryId);
      if (entry && sortKey && sortKey !== entry.sortKey) {
        await database.entries.update(entryId, { sortKey });
      }
    }),
};

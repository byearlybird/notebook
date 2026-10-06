import { localDayKey, startOfWeek } from "@studio/utils";
import { generateKeyBetween } from "jittered-fractional-indexing";
import { entriesCollection } from "./entry-collection.ts";
import { childrenByParent, compareEntries, entriesById, withContent } from "./entry-model.ts";
import type { Content, Entry, EntryPeriod } from "./entry-model.ts";

type PersistenceTransaction = { isPersisted: { promise: Promise<unknown> } };

function observePersistence(transaction: PersistenceTransaction): void {
  void transaction.isPersisted.promise.catch((error: unknown) => {
    console.error("Failed to persist entry mutation", error);
  });
}

function readEntries(): Entry[] {
  return [...entriesCollection.state.values()];
}

function replaceEntry(entry: Entry): void {
  observePersistence(
    entriesCollection.update(entry.id, (draft) => {
      Object.assign(draft, entry);
    }),
  );
}

/** Every descendant id of id, at any depth, for an optimistic cascading delete. */
function descendantIds(entries: Entry[], id: string): string[] {
  const byParent = childrenByParent(entries);
  const ids: string[] = [];
  const stack = [...(byParent.get(id) ?? [])];
  for (let entry = stack.pop(); entry; entry = stack.pop()) {
    ids.push(entry.id);
    stack.push(...(byParent.get(entry.id) ?? []));
  }
  return ids;
}

/** The top-level ancestor whose date and period file the whole nested group. */
function rootAncestor(entry: Entry, byId: Map<string, Entry>): Entry {
  let root = entry;
  for (let current = entry; current.parentId !== null;) {
    const parent = byId.get(current.parentId);
    if (!parent) break;
    root = parent;
    current = parent;
  }
  return root;
}

/** A week's entries are all filed under the day that week starts on. */
function planDate(date: Date, period: EntryPeriod): Date {
  return period === "week" ? startOfWeek(date) : date;
}

function makeEntry(
  content: Content,
  date: string,
  period: EntryPeriod,
  sortKey: string,
  parentId: string | null,
): Entry {
  return {
    ...content,
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    date,
    period,
    sortKey,
    parentId,
  };
}

/** The entries whose fractional ranks can be compared directly. */
function entriesInScope(
  entries: Entry[],
  parentId: string | null,
  date: string,
  period: EntryPeriod,
): Entry[] {
  return entries.filter((entry) =>
    parentId === null
      ? entry.parentId === null && entry.date === date && entry.period === period
      : entry.parentId === parentId,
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
  ) => void;
  saveEntry: (entry: Entry) => void;
  updateEntry: (id: string, transform: (content: Content) => Content) => void;
  deleteEntry: (id: string) => void;
  moveEntry: (
    entryId: string,
    targetDate: Date,
    orderedIds: string[],
    targetPeriod: EntryPeriod,
  ) => void;
  indentEntry: (id: string) => void;
  outdentEntry: (id: string) => void;
  reorderSiblings: (parentId: string, entryId: string, orderedIds: string[]) => void;
};

export const entryActions: EntryActions = {
  createEntry: (date, content, parentId, period = "day") => {
    const plannedDate = planDate(date, period);
    const dateKey = localDayKey(plannedDate);
    const current = readEntries();
    const entry = makeEntry(
      content,
      dateKey,
      period,
      appendSortKey(entriesInScope(current, parentId, dateKey, period)),
      parentId,
    );
    observePersistence(entriesCollection.insert(entry));
  },

  saveEntry: (entry) => {
    const current = entriesCollection.get(entry.id);
    if (current) replaceEntry(withContent(current, entry));
  },

  updateEntry: (id, transform) => {
    const current = entriesCollection.get(id);
    if (current) replaceEntry(withContent(current, transform(current)));
  },

  deleteEntry: (id) => {
    const current = readEntries();
    observePersistence(entriesCollection.delete([id, ...descendantIds(current, id)]));
  },

  moveEntry: (entryId, targetDate, orderedIds, targetPeriod) => {
    const byId = entriesById(readEntries());
    const moving = byId.get(entryId);
    if (!moving) return;
    const targetKey = localDayKey(targetDate);
    const samePlacement = targetKey === moving.date && moving.period === targetPeriod;
    const ordered = orderedIds
      .flatMap((id) => byId.get(id) ?? [])
      .filter(
        (entry) =>
          entry.id === entryId ||
          (entry.parentId === null && entry.date === targetKey && entry.period === targetPeriod),
      );
    const sortKey = sortKeyAt(ordered, entryId);
    if (!sortKey) return;
    const placed = {
      ...moving,
      sortKey,
      date: samePlacement ? moving.date : targetKey,
      period: samePlacement ? moving.period : targetPeriod,
    };
    if (
      placed.sortKey !== moving.sortKey ||
      placed.date !== moving.date ||
      placed.period !== moving.period
    ) {
      replaceEntry(placed);
    }
  },

  indentEntry: (id) => {
    const current = readEntries();
    const byId = entriesById(current);
    const entry = byId.get(id);
    if (!entry) return;
    const siblings = entriesInScope(current, entry.parentId, entry.date, entry.period).sort(
      compareEntries,
    );
    const index = siblings.findIndex((candidate) => candidate.id === id);
    const target = index > 0 ? siblings[index - 1] : undefined;
    if (!target) return;
    const children = childrenByParent(current).get(target.id) ?? [];
    replaceEntry({ ...entry, parentId: target.id, sortKey: appendSortKey(children) });
  },

  outdentEntry: (id) => {
    const current = readEntries();
    const byId = entriesById(current);
    const entry = byId.get(id);
    const parent = entry?.parentId ? byId.get(entry.parentId) : undefined;
    if (!entry || !parent) return;

    const newParentId = parent.parentId;
    const root = rootAncestor(entry, byId);
    const siblings = entriesInScope(current, newParentId, root.date, root.period)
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
    replaceEntry({
      ...entry,
      parentId: newParentId,
      sortKey,
      date: newParentId === null ? root.date : entry.date,
      period: newParentId === null ? root.period : entry.period,
    });
  },

  reorderSiblings: (parentId, entryId, orderedIds) => {
    const byId = entriesById(readEntries());
    const ordered = orderedIds
      .flatMap((id) => byId.get(id) ?? [])
      .filter((entry) => entry.parentId === parentId);
    const entry = byId.get(entryId);
    const sortKey = sortKeyAt(ordered, entryId);
    if (entry && sortKey && sortKey !== entry.sortKey) replaceEntry({ ...entry, sortKey });
  },
};

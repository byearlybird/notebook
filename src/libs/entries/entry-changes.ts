import type { Tx } from "@byearlybird/starling-db";
import { recordsIn } from "../collections";
import { entryMutators } from "./entry-actions";
import { pinnedAt } from "./entry-model";
import type { Entry, EntryCollections, EntryID, EntryKind, TaskStatus } from "./entry-schema";
import { sameText, trimText } from "./rich-text";

type EntryTx = Tx<EntryCollections>;
type StoredEntry = EntryCollections["entries"];

const { row } = recordsIn<EntryCollections>();

export type EntryFields = Partial<
  Omit<Entry, "id" | "kind" | "status"> & { kind: EntryKind; status: TaskStatus | null }
>;

/**
 * What a write did to one entry. `null` is an entry that isn't there; otherwise both sides name the
 * same fields, unless the entry was made or deleted, when the other side holds all of them.
 */
export type EntryChange = {
  id: EntryID;
  before: EntryFields | null;
  after: EntryFields | null;
};

/** Fields that mean something only together, so they are restored together or not at all. */
const FIELD_GROUPS = [
  ["text", "pieces"],
  ["kind", "status"],
  ["parentId", "date", "sortKey"],
  ["pinned"],
  ["collapsed"],
] as const satisfies (keyof EntryFields)[][];

type FieldGroup = (typeof FIELD_GROUPS)[number];

/** Space around text comes and goes as its row closes, so it counts as no change. */
function holds(current: EntryFields, expected: EntryFields, group: FieldGroup): boolean {
  if (group[0] === "text") {
    if (expected.text === undefined) return true;
    if (current.text === undefined) return false;
    return sameText(
      trimText({ text: current.text, pieces: current.pieces }),
      trimText({ text: expected.text, pieces: expected.pieces }),
    );
  }
  return group.every(
    (field) => expected[field] === undefined || current[field] === expected[field],
  );
}

export function changesNothing({ before, after }: EntryChange): boolean {
  if (before === null || after === null) return before === after;
  return FIELD_GROUPS.every((group) => holds(before, after, group));
}

/** One change per entry, from before the first to after the last. */
export function joinChanges(changes: readonly EntryChange[]): EntryChange[] {
  const byId = new Map<EntryID, EntryChange>();
  for (const change of changes) {
    const { id } = change;
    const earlier = byId.get(id);
    const joined = earlier
      ? {
          id,
          before: earlier.before && { ...change.before, ...earlier.before },
          after: change.after && { ...earlier.after, ...change.after },
        }
      : change;
    if (joined.before === null && joined.after === null) byId.delete(id);
    else byId.set(id, joined);
  }
  return [...byId.values()];
}

/** Runs a write, and returns what it changed as the transaction saw it. */
export function recordChanges(tx: EntryTx, write: (tx: EntryTx) => void): EntryChange[] {
  const changes: EntryChange[] = [];
  write({
    get: (collection, id) => tx.get(collection, id),
    query: (collection, query) => tx.query(collection, query),
    count: (collection, query) => tx.count(collection, query),
    collections: () => tx.collections(),
    stamps: (collection, id) => tx.stamps(collection, id),
    deletedIds: (collection, limit) => tx.deletedIds(collection, limit),
    insert: (collection, id, values) => {
      tx.insert(collection, id, values);
      changes.push({ id, before: null, after: values });
    },
    update: (collection, id, values) => {
      const current: EntryFields = tx.get(collection, id) ?? {};
      tx.update(collection, id, values);
      const before = Object.fromEntries(
        // Null, as a field left undefined would be left alone when it is restored.
        Object.keys(values).map((field) => [field, current[field as keyof EntryFields] ?? null]),
      );
      changes.push({ id, before, after: values });
    },
    delete: (collection, id) => {
      const before = tx.get(collection, id);
      tx.delete(collection, id);
      if (before) changes.push({ id, before, after: null });
    },
  });
  return joinChanges(changes);
}

/** Whether an entry can go where a change puts it, the tree having perhaps changed elsewhere. */
function canPlace(tx: EntryTx, id: EntryID, current: EntryFields, fields: EntryFields): boolean {
  const { parentId = current.parentId, date = current.date } = fields;
  const visited = new Set([id]);
  for (let above = parentId; above; above = row(tx, "entries", above)?.parentId) {
    const parent = row(tx, "entries", above);
    if (!parent || parent.date !== date || visited.has(above)) return false;
    visited.add(above);
  }
  return true;
}

/** Returns whether every field was still as the change expects, and so was set. */
function applyFields(tx: EntryTx, id: EntryID, before: EntryFields, after: EntryFields): boolean {
  const current = row(tx, "entries", id);
  if (!current) return false;
  let applied = true;
  const fields: EntryFields = {};
  for (const group of FIELD_GROUPS) {
    const named = group.filter((field) => after[field] !== undefined);
    if (named.length === 0) continue;
    const values = Object.fromEntries(named.map((field) => [field, after[field]]));
    const isPlacement = group[0] === "parentId";
    const isAllowed = !isPlacement || canPlace(tx, id, current, values);
    if (isAllowed && holds(current, before, group)) {
      Object.assign(fields, values);
    } else {
      applied = false;
    }
  }
  if (fields.pinned) fields.pinned = pinnedAt(fields.parentId ?? current.parentId, true);
  // Both kinds' fields are written together, so the entry stays one kind or the other.
  tx.update("entries", id, fields as Partial<StoredEntry>);
  return applied;
}

/**
 * Sets only what still is as the change expects, so an edit from another device is never undone.
 * An entry is deleted only once the rest is in, as its words may be going back to another.
 */
export function applyChanges(tx: EntryTx, changes: readonly EntryChange[]): void {
  let applied = true;
  for (const { id, before, after } of changes) {
    if (before === null && after) tx.insert("entries", id, after as StoredEntry);
  }
  for (const { id, before, after } of changes) {
    if (before && after && !applyFields(tx, id, before, after)) applied = false;
  }
  if (!applied) return;
  const deleted = changes.filter(({ id, before, after }) => {
    const current = row(tx, "entries", id);
    if (after !== null || !before || !current) return false;
    return FIELD_GROUPS.every((group) => group[0] === "collapsed" || holds(current, before, group));
  });
  entryMutators.deleteEntries(
    tx,
    deleted.map(({ id }) => id),
  );
}

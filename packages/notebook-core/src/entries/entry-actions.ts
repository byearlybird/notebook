import type { Transaction } from "@byearlybird/starling-client";
import { localDayKey } from "@studio/utils";
import type { DayKey } from "@studio/utils";
import { generateKeyBetween, generateNKeysBetween } from "jittered-fractional-indexing";
import type { collections, NotebookSpace } from "../db";
import { compareEntries, pinnedAt, withContent } from "./entry-model";
import { newEntryID } from "./entry-schema";
import type { Content } from "./entry-model";
import type { OutlineChange, OutlineRow, SiblingList } from "./entry-outline";
import type { Entry, EntryID } from "./entry-schema";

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
  pinned: boolean,
  id: EntryID,
): Entry {
  return withContent(
    {
      id,
      createdAt: new Date().toISOString(),
      date,
      sortKey,
      parentId,
      pinned: pinnedAt(parentId, pinned),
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
  target: Exclude<MoveTarget, { kind: "pinned" }>,
): Promise<{ parentId: EntryID | null; date: DayKey } | null> {
  if (target.kind === "day") return { parentId: null, date: localDayKey(target.date) };
  if (target.parentId === entryId) return null;
  if ((await descendantIds(tx, entryId)).includes(target.parentId)) return null;
  const parent = await tx.get("entries", target.parentId);
  if (!parent) return null;
  return { parentId: parent.id, date: parent.date };
}

/**
 * Pins an entry dropped on Pinned. One already at the top level keeps its
 * rank; a child is lifted to the end of its day's top level.
 */
async function pinAtTopLevel(tx: Tx, entry: Entry): Promise<void> {
  if (entry.parentId === null) {
    if (!entry.pinned) await tx.update("entries", entry.id, { pinned: true });
    return;
  }
  const roots = await entriesInScope(tx, null, entry.date);
  await tx.update("entries", entry.id, {
    parentId: null,
    sortKey: appendSortKey(roots),
    pinned: true,
  });
}

/**
 * The most of ids that already stand in rising rank order, so a reordered list
 * rewrites as few ranks as it can. Small lists, so the quadratic search is fine.
 */
function longestRankedRun(ids: readonly EntryID[], stored: Map<EntryID, Entry>): Set<EntryID> {
  const entries = ids.flatMap((id) => stored.get(id) ?? []);
  // For each entry, the longest rising run that ends on it, and the entry before it in that run.
  const lengths: number[] = [];
  const previous: number[] = [];
  let last = -1;
  for (const [index, entry] of entries.entries()) {
    lengths[index] = 1;
    previous[index] = -1;
    for (let earlier = 0; earlier < index; earlier++) {
      if (compareEntries(entries[earlier]!, entry) < 0 && lengths[earlier]! + 1 > lengths[index]!) {
        lengths[index] = lengths[earlier]! + 1;
        previous[index] = earlier;
      }
    }
    if (last === -1 || lengths[index]! > lengths[last]!) last = index;
  }
  const run = new Set<EntryID>();
  for (let index = last; index !== -1; index = previous[index]!) run.add(entries[index]!.id);
  return run;
}

/** Files id in list at sortKey: a row the document added is stored, one stored elsewhere is moved. */
async function placeEntry(
  tx: Tx,
  id: EntryID,
  sortKey: string,
  list: SiblingList,
  added: Map<EntryID, OutlineRow>,
  pinNewRoots: boolean,
): Promise<void> {
  const { parentId, date } = list;
  const stored = await tx.state("entries", id);
  if (stored.kind === "live") {
    // A nested entry is never pinned, even one pinned on another device while
    // it was nested, so one that comes out from under its parent is unpinned.
    const wasRoot = stored.record.parentId === null;
    const pinned = wasRoot && pinnedAt(parentId, stored.record.pinned);
    await tx.update("entries", id, { parentId, sortKey, date, pinned });
    if (stored.record.date !== date) await refileDescendants(tx, id, date);
    return;
  }
  const row = added.get(id);
  // A deleted ID can't be stored again; the editor gives a row that comes back a new one.
  if (!row || stored.kind === "deleted") return;
  await tx.insert("entries", makeEntry(row.content, date, sortKey, parentId, pinNewRoots, id));
}

/**
 * Gives every member of list that isn't already in rank order a rank where the
 * document has it. Siblings the document doesn't show, such as a day's
 * unpinned roots in Pinned, keep their place: a run of rows goes right after
 * the ranked row above it, before whatever followed that row.
 */
async function placeSiblings(
  tx: Tx,
  list: SiblingList,
  added: Map<EntryID, OutlineRow>,
  pinNewRoots: boolean,
): Promise<void> {
  const siblings = (await entriesInScope(tx, list.parentId, list.date)).sort(compareEntries);
  const siblingsById = new Map(siblings.map((entry) => [entry.id, entry]));
  const kept = longestRankedRun(list.ids, siblingsById);
  const listed = new Set(list.ids);
  // The siblings whose ranks stand: those kept, and those the document doesn't list.
  const settled = siblings.filter((entry) => kept.has(entry.id) || !listed.has(entry.id));

  let previousKept: Entry | undefined;
  let run: EntryID[] = [];
  const placeRun = async (nextKept: Entry | undefined) => {
    if (run.length === 0) return;
    let lower: string | undefined;
    let upper: string | undefined;
    if (previousKept) {
      lower = previousKept.sortKey;
      // Two devices can give siblings the same rank, and no rank fits between equals.
      upper = settled.find((entry) => entry.sortKey > previousKept!.sortKey)?.sortKey;
    } else if (nextKept) {
      upper = nextKept.sortKey;
      lower = settled.findLast((entry) => entry.sortKey < nextKept.sortKey)?.sortKey;
    } else {
      lower = settled.at(-1)?.sortKey;
    }
    const sortKeys = generateNKeysBetween(lower, upper, run.length);
    for (const [index, id] of run.entries()) {
      await placeEntry(tx, id, sortKeys[index]!, list, added, pinNewRoots);
    }
    run = [];
  };

  for (const id of list.ids) {
    if (!kept.has(id)) {
      run.push(id);
      continue;
    }
    const entry = siblingsById.get(id);
    await placeRun(entry);
    previousKept = entry;
  }
  await placeRun(undefined);
}

/**
 * Deletes an entry, or, if it has children, only clears its text: there's no
 * undo to bring children back, and they may be folded away or from another device.
 */
async function deleteOrClear(tx: Tx, id: EntryID): Promise<void> {
  const current = await tx.get("entries", id);
  if (!current) return;
  if ((await childrenOf(tx, [id])).length === 0) {
    await tx.delete("entries", id);
    return;
  }
  if (current.text !== "") await tx.update("entries", id, { text: "" });
}

/**
 * Writes what an editor's document changed, inside the caller's transaction,
 * so the cut and joined halves of a split or a merge are never stored apart.
 * Rows are placed before any is removed: a removed row's children the document
 * moved elsewhere have left it by then. Top-level rows it adds are pinned when
 * pinNewRoots is, as rows typed into Pinned are. An entry another device
 * deleted meanwhile is skipped.
 */
export async function writeOutline(
  tx: Tx,
  change: OutlineChange,
  pinNewRoots: boolean,
): Promise<void> {
  const added = new Map(change.added.map((row) => [row.id, row]));
  for (const list of change.lists) await placeSiblings(tx, list, added, pinNewRoots);
  for (const { id, content, textChanged, kindChanged } of change.edited) {
    const current = await tx.get("entries", id);
    if (!current) continue;
    // Only what changed is written, so typing never undoes a task ticked on another device.
    if (kindChanged) {
      const text = textChanged ? content.text : current.text;
      await writeContent(tx, current, { ...content, text });
    } else if (textChanged) {
      await tx.update("entries", id, { text: content.text });
    }
  }
  for (const id of change.removed) await deleteOrClear(tx, id);
}

/**
 * The list a dragged entry lands in: the top level of a day, Pinned, or under
 * another entry. Pinned isn't ordered by rank, so a drop there only pins the
 * entry, at the top level of its own day.
 */
export type MoveTarget =
  | { kind: "day"; date: Date }
  | { kind: "pinned" }
  | { kind: "child"; parentId: EntryID };

export type EntryActions = {
  /**
   * Appends entries under parentId, in order, in one transaction, so a
   * failure leaves none of them behind. Does nothing if the parent is gone.
   */
  appendChildren: (parentId: EntryID, contents: Content[]) => Promise<void>;
  updateEntry: (id: EntryID, transform: (content: Content) => Content) => Promise<void>;
  /**
   * Deletes an entry with no children. One that has gained children, perhaps
   * from another device, is left alone: there's no undo to bring them back.
   */
  deleteEntry: (id: EntryID) => Promise<void>;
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
   * Nests an entry last under the sibling above it, unfolding that sibling.
   * An editor nests rows by editing its document, which can't unfold a row,
   * so it uses this only to nest under a folded one.
   */
  indentEntry: (id: EntryID) => Promise<void>;
};

/**
 * The writes to entries made outside an editor's document: its toolbar, a drag,
 * the Tasks tab. Each runs as one transaction, so one never computes its
 * placement from rows another is changing. A document's own edits are `writeOutline`'s.
 */
export function createEntryActions(space: NotebookSpace): EntryActions {
  return {
    appendChildren: (parentId, contents) =>
      space.transaction(async (tx) => {
        const parent = await tx.get("entries", parentId);
        if (!parent) return;
        // A child is filed with its parent, so a view's filings hold whole trees.
        let sortKey = appendSortKey(await childrenOf(tx, [parentId]));
        for (const content of contents) {
          await tx.insert(
            "entries",
            makeEntry(content, parent.date, sortKey, parentId, false, newEntryID()),
          );
          sortKey = generateKeyBetween(sortKey, null);
        }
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

    deleteEntry: (id) =>
      space.transaction(async (tx) => {
        if ((await childrenOf(tx, [id])).length > 0) return;
        await tx.delete("entries", id);
      }),

    moveEntry: (entryId, target, orderedIds) =>
      space.transaction(async (tx) => {
        // The moving entry is always one of the ids the drop reports.
        const stored = await storedEntries(tx, orderedIds);
        const moving = stored.find((entry) => entry.id === entryId);
        if (!moving) return;
        if (target.kind === "pinned") {
          await pinAtTopLevel(tx, moving);
          return;
        }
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
        if (!entry) return;
        const siblings = (await entriesInScope(tx, entry.parentId, entry.date)).sort(
          compareEntries,
        );
        const index = siblings.findIndex((candidate) => candidate.id === id);
        const target = index > 0 ? siblings[index - 1] : undefined;
        if (!target) return;
        const children = await entriesInScope(tx, target.id, entry.date);
        await tx.update("entries", id, {
          parentId: target.id,
          sortKey: appendSortKey(children),
          pinned: pinnedAt(target.id, entry.pinned),
        });
        // The entry joins the end of its new parent's children, which must be on screen.
        if (target.collapsed) await tx.update("entries", target.id, { collapsed: false });
      }),
  };
}

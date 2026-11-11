import type { DayKey } from "@studio/utils";
import type { Content, EntryNode } from "./entry-model";
import type { EntryID } from "./entry-schema";

/**
 * An entry as one line of an editor's document. A document is a flat run of
 * rows in reading order, and a row is nested under the nearest row above it
 * that is one level up.
 */
export type OutlineRow = {
  readonly id: EntryID;
  /** Levels below the document's top level. */
  readonly depth: number;
  /** The day the row is filed under, which is its root's. */
  readonly date: DayKey;
  readonly content: Content;
  /** Whether the row has children folded away. The document leaves those out. */
  readonly collapsed: boolean;
};

/** The rows a document shows for trees: each entry, then its children unless they are folded. */
export function outlineRows(trees: readonly EntryNode[]): OutlineRow[] {
  const rows: OutlineRow[] = [];
  const addTree = (node: EntryNode, depth: number, date: DayKey) => {
    const collapsed = node.collapsed && node.children.length > 0;
    const { kind, text, status } = node;
    // Built by kind so kind and status stay a valid pair.
    const content: Content =
      kind === "task" ? { kind, text, status } : { kind, text, status: null };
    rows.push({ id: node.id, depth, date, content, collapsed });
    if (!collapsed) for (const child of node.children) addTree(child, depth + 1, date);
  };
  for (const root of trees) addTree(root, 0, root.date);
  return rows;
}

/** A stored row's content, with only the fields the document changed marked. */
export type ContentEdit = {
  readonly id: EntryID;
  readonly content: Content;
  readonly textChanged: boolean;
  /** Kind and status change together, since they are one valid pair. */
  readonly kindChanged: boolean;
};

/** The children of one parent, or one day's top level, in the order the document has them. */
export type SiblingList = {
  readonly parentId: EntryID | null;
  readonly date: DayKey;
  readonly ids: readonly EntryID[];
};

/** What a document changed since the rows it was last in step with. */
export type OutlineChange = {
  /** Rows the document gained, stored where `lists` puts them. */
  readonly added: readonly OutlineRow[];
  readonly edited: readonly ContentEdit[];
  readonly removed: readonly EntryID[];
  /** Every sibling list that gained a member or changed its order, parents before their children. */
  readonly lists: readonly SiblingList[];
};

/**
 * Each row's sibling list, keyed by its parent, or by its day for a top level:
 * Pinned's top level mixes days, and ranks compare only within one. A map
 * keeps insertion order, and a parent's own list starts before its children's.
 */
function siblingLists(rows: readonly OutlineRow[]): Map<string, SiblingList & { ids: EntryID[] }> {
  const lists = new Map<string, SiblingList & { ids: EntryID[] }>();
  const ancestors: OutlineRow[] = [];
  for (const row of rows) {
    // A row deeper than one level below the row above it nests as far as it can.
    const depth = Math.min(Math.max(row.depth, 0), ancestors.length);
    ancestors.length = depth;
    const parent = ancestors.at(-1);
    const key = parent ? parent.id : `day:${row.date}`;
    const list = lists.get(key);
    if (list) list.ids.push(row.id);
    else lists.set(key, { parentId: parent?.id ?? null, date: row.date, ids: [row.id] });
    ancestors.push(row);
  }
  return lists;
}

/** Whether ids appear in within, in the same order: a list that only lost members needs no new ranks. */
function isSubsequence(ids: readonly EntryID[], within: readonly EntryID[]): boolean {
  let from = 0;
  for (const id of ids) {
    const index = within.indexOf(id, from);
    if (index === -1) return false;
    from = index + 1;
  }
  return true;
}

function sameMarking(left: Content, right: Content): boolean {
  return left.kind === right.kind && left.status === right.status;
}

/**
 * What doc changed since base, the rows the document last agreed with storage
 * on, or null if nothing. Only differences are reported, so writing them
 * leaves alone whatever another device changed meanwhile.
 */
export function outlineChange(
  base: readonly OutlineRow[],
  doc: readonly OutlineRow[],
): OutlineChange | null {
  const baseById = new Map(base.map((row) => [row.id, row]));
  const docIds = new Set(doc.map((row) => row.id));

  const added: OutlineRow[] = [];
  const edited: ContentEdit[] = [];
  for (const row of doc) {
    const before = baseById.get(row.id);
    if (!before) {
      added.push(row);
      continue;
    }
    const textChanged = before.content.text !== row.content.text;
    const kindChanged = !sameMarking(before.content, row.content);
    if (textChanged || kindChanged) {
      edited.push({ id: row.id, content: row.content, textChanged, kindChanged });
    }
  }
  const removed = base.filter((row) => !docIds.has(row.id)).map((row) => row.id);

  const baseLists = siblingLists(base);
  const lists: SiblingList[] = [];
  for (const [key, list] of siblingLists(doc)) {
    const before = baseLists.get(key);
    if (!before || !isSubsequence(list.ids, before.ids)) lists.push(list);
  }

  if (added.length + edited.length + removed.length + lists.length === 0) return null;
  return { added, edited, removed, lists };
}

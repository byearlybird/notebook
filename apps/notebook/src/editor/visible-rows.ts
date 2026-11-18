import type { DayKey } from "@studio/utils";
import { treeHeight } from "../entries/entry-model";
import type { EntryNode } from "../entries/entry-model";
import type { EntryID } from "../entries/entry-schema";

/** Root, child, grandchild -- Tab stops indenting past this many levels. */
export const MAX_NESTING_DEPTH = 3;

/**
 * A row as the page shows it. The editor's rules read the rows from this list,
 * in the order they read down the page, so "the row below" means the same to
 * a key as it does to the eye.
 */
export type VisibleRow = {
  id: EntryID;
  dayKey: DayKey;
  /** 0 at a day's top level. */
  depth: number;
  /** Levels the row's tree spans, folded rows included: 1 for a row with nothing under it. */
  treeHeight: number;
  /** Whether a row precedes it in its own list, which is the row Tab nests it under. */
  hasSiblingAbove: boolean;
};

/**
 * The rows of the trees as they read down the page: each day's in turn, a
 * row's children right after it, and nothing of what is folded away.
 */
export function visibleRows(nodes: readonly EntryNode[]): VisibleRow[] {
  const rows: VisibleRow[] = [];
  const visit = (list: readonly EntryNode[], depth: number) => {
    for (const [index, node] of list.entries()) {
      rows.push({
        id: node.id,
        dayKey: node.date,
        depth,
        treeHeight: treeHeight(node),
        // The top level holds every day's rows in turn, and a day's first row has none above it.
        hasSiblingAbove: list[index - 1]?.date === node.date,
      });
      if (!node.collapsed) visit(node.children, depth + 1);
    }
  };
  visit(nodes, 0);
  return rows;
}

type RowShape = Pick<VisibleRow, "depth" | "treeHeight">;

/** Whether a row can nest under the one above it: there is one, and its deepest row still fits. */
export function canNest(row: RowShape & Pick<VisibleRow, "hasSiblingAbove">): boolean {
  return row.hasSiblingAbove && row.depth + 1 + row.treeHeight <= MAX_NESTING_DEPTH;
}

/** Whether a row has nothing under it, folded or not. */
export function isLeaf(row: RowShape): boolean {
  return row.treeHeight === 1;
}

/** Whether a row can be lifted out of the list it is nested in. */
export function canLift(row: RowShape): boolean {
  return row.depth > 0;
}

/** Whether a row folds: only one with rows under it does. */
export function canFold(row: RowShape): boolean {
  return !isLeaf(row);
}

/** There's no undo, so a row can't be deleted with its children in one press. */
export function canDelete(row: RowShape): boolean {
  return isLeaf(row);
}

/** Only a top-level row is pinned. */
export function canPin(row: RowShape): boolean {
  return row.depth === 0;
}

/**
 * Whether a row, with text as it reads now, can be filed on another day. A
 * child is filed with its root. An empty row is deleted as the picker commits
 * it, unless it has children to keep it. Only the toolbar asks: the move
 * itself is left to storage, which files only a top-level entry.
 */
export function canMoveToDay(row: RowShape, text: string): boolean {
  return canPin(row) && (text.trim() !== "" || !isLeaf(row));
}

/** Whether a row, with text as it reads now, has anything to put on the clipboard; only the toolbar asks. */
export function canCopy(row: RowShape, text: string): boolean {
  return text !== "" || !isLeaf(row);
}

/** The row above (-1) or below (1) id as the page reads, on any day or only its own. */
export function neighbour(
  rows: readonly VisibleRow[],
  id: EntryID,
  direction: 1 | -1,
  within: "day" | "page",
): VisibleRow | undefined {
  const index = rows.findIndex((row) => row.id === id);
  const row = rows[index];
  const other = rows[index + direction];
  if (!row || !other) return undefined;
  return within === "page" || other.dayKey === row.dayKey ? other : undefined;
}

/** The rows from one to another, whichever comes first, both included; none if either is off the page. */
export function rowsBetween(
  rows: readonly VisibleRow[],
  oneId: EntryID,
  otherId: EntryID,
): VisibleRow[] {
  const one = rows.findIndex((row) => row.id === oneId);
  const other = rows.findIndex((row) => row.id === otherId);
  if (one === -1 || other === -1) return [];
  return rows.slice(Math.min(one, other), Math.max(one, other) + 1);
}

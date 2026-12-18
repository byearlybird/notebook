import type { DayKey } from "@studio/utils";
import { treeHeight } from "../entries/entry-model";
import type { EntryNode } from "../entries/entry-model";
import type { EntryID } from "../entries/entry-schema";

export const MAX_NESTING_DEPTH = 3;

export type VisibleRow = {
  id: EntryID;
  dayKey: DayKey;
  depth: number;
  /** Folded rows included. */
  treeHeight: number;
  hasSiblingAbove: boolean;
};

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

export function canNest(row: RowShape & Pick<VisibleRow, "hasSiblingAbove">): boolean {
  return row.hasSiblingAbove && row.depth + 1 + row.treeHeight <= MAX_NESTING_DEPTH;
}

export function isLeaf(row: RowShape): boolean {
  return row.treeHeight === 1;
}

export function canLift(row: RowShape): boolean {
  return row.depth > 0;
}

export function canFold(row: RowShape): boolean {
  return !isLeaf(row);
}

export function canDelete(row: RowShape): boolean {
  return isLeaf(row);
}

export function canPin(row: RowShape): boolean {
  return row.depth === 0;
}

/**
 * A child is filed with its root. An empty row is deleted as the picker commits it, unless it has
 * children to keep it.
 */
export function canMoveToDay(row: RowShape, text: string): boolean {
  return canPin(row) && (text.trim() !== "" || !isLeaf(row));
}

export function canCopy(row: RowShape, text: string): boolean {
  return text !== "" || !isLeaf(row);
}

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

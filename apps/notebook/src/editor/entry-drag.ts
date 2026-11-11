import { localDayFromKey, parseDayKey } from "@studio/utils";
import { useEffect, useRef } from "react";
import type { RefObject } from "react";
import Sortable from "sortablejs";
import type { MoveTarget } from "@studio/notebook-core/entries/entry-actions";
import { parseEntryID } from "@studio/notebook-core/entries/entry-schema";
import type { EntryID } from "@studio/notebook-core/entries/entry-schema";
import { INDENT_REM } from "./entry-node";

/** Root, child, grandchild -- nothing nests past this many levels. */
export const MAX_NESTING_DEPTH = 3;

/** Long enough to tell a hold from a tap, short enough not to feel stuck. */
const HOLD_TO_DRAG_MS = 300;

/** How far a press may travel during the hold and still lift the row, rather than scroll. */
const HOLD_SLOP_PX = 4;

/** Every editor, of every day and of Pinned, shares one group, so entries drag between any of them. */
const DRAG_GROUP = "entries";

/** A row of an editor as the page shows it, read back from its element. */
type DomRow = { id: EntryID; depth: number; folded: boolean; element: HTMLElement };

/** Where a dragged entry would land. */
type Landing = { target: MoveTarget; orderedIds: EntryID[] };

type Drag = {
  entryId: EntryID;
  /** The dragged row and the rows nested under it, which move with it. */
  movingIds: Set<EntryID>;
  /** Levels the dragged rows span, folded ones included, 1 for a row with none nested under it. */
  height: number;
  /** One level of nesting, in pixels. */
  indentPx: number;
  indicator: HTMLDivElement;
  landing: Landing | null;
};

function shownRows(root: HTMLElement): DomRow[] {
  return [...root.children].flatMap((element) => {
    if (!(element instanceof HTMLElement)) return [];
    const id = parseEntryID(element.dataset.id);
    if (!id.ok) return [];
    const depth = Number(element.dataset.depth ?? 0);
    return [{ id: id.value, depth, folded: element.dataset.folded !== undefined, element }];
  });
}

/** The row at index and every row nested under it. */
export function treeAt<Row extends { depth: number }>(rows: Row[], index: number): Row[] {
  const top = rows[index];
  if (!top) return [];
  const tree = [top];
  for (const row of rows.slice(index + 1)) {
    if (row.depth <= top.depth) break;
    tree.push(row);
  }
  return tree;
}

/** Levels a row and the rows nested under it span, 1 for a row alone. */
export function treeLevels(tree: { depth: number }[]): number {
  const [top] = tree;
  if (!top) return 0;
  return Math.max(...tree.map((row) => row.depth)) - top.depth + 1;
}

/** Where a root files what lands at its top level, read off the root itself, since a drop can land in another editor's. */
function topLevelTarget(root: HTMLElement): MoveTarget | null {
  if (root.dataset.list === "pinned") return { kind: "pinned" };
  const day = parseDayKey(root.dataset.dayKey, "day key");
  return day.ok ? { kind: "day", date: localDayFromKey(day.value) } : null;
}

/**
 * The pointer's horizontal position. Sortable's fallback drag hands on a plain
 * object carrying the pointer's coordinates rather than the event it came from.
 */
function pointerX(pointer: object): number | null {
  return "clientX" in pointer && typeof pointer.clientX === "number" ? pointer.clientX : null;
}

/**
 * Where the drag would land for a pointer move over `event.related`. Rows are
 * flat, so the gap between two of them can belong to more than one level: the
 * pointer's distance in from the editor's edge picks among those the rows
 * around the gap allow. Null where the entry can't land.
 */
function landingFor(drag: Drag, event: Sortable.MoveEvent, pointer: object): Landing | null {
  const root = event.to;
  const rows = shownRows(root).filter((row) => !drag.movingIds.has(row.id));
  // Hovering the editor itself rather than a row is past one end of its rows.
  const relatedIndex = rows.findIndex((row) => row.element === event.related);
  let index: number;
  if (relatedIndex !== -1) index = relatedIndex + (event.willInsertAfter ? 1 : 0);
  else if (event.related === root) index = event.willInsertAfter ? rows.length : 0;
  else return null;

  const above = rows[index - 1];
  const below = rows[index];
  const shallowest = below?.depth ?? 0;
  // Children folded away can't be ranked among, so nothing lands inside a folded row.
  const underAbove = above ? above.depth + (above.folded ? 0 : 1) : 0;
  const deepest = Math.min(underAbove, MAX_NESTING_DEPTH - drag.height);
  if (deepest < shallowest) return null;

  const rootRect = root.getBoundingClientRect();
  const { indentPx } = drag;
  const x = pointerX(pointer);
  const pointed = x === null ? shallowest : Math.floor((x - rootRect.left) / indentPx);
  const depth = Math.min(Math.max(pointed, shallowest), deepest);

  let target: MoveTarget | null;
  let siblings: DomRow[];
  if (depth === 0) {
    target = topLevelTarget(root);
    siblings = rows.filter((row) => row.depth === 0);
  } else {
    const parentIndex = rows.findLastIndex((row, at) => at < index && row.depth === depth - 1);
    const parent = rows[parentIndex];
    target = parent ? { kind: "child", parentId: parent.id } : null;
    siblings = treeAt(rows, parentIndex).filter((row) => row.depth === depth);
  }
  if (!target) return null;

  // Siblings are in the rows' order, so those above the gap come first.
  const rowsAbove = new Set(rows.slice(0, index));
  const firstBelow = siblings.findIndex((row) => !rowsAbove.has(row));
  const split = firstBelow === -1 ? siblings.length : firstBelow;
  const before = siblings.slice(0, split).map((row) => row.id);
  const after = siblings.slice(split).map((row) => row.id);

  // Pinned's top level is in date order, not by rank, so a drop anywhere in it
  // only pins the entry, and no line marks a place.
  if (target.kind === "pinned") {
    drag.indicator.hidden = true;
  } else {
    const lineY = above ? above.element.getBoundingClientRect().bottom : rootRect.top;
    const leftPx = rootRect.left + depth * indentPx;
    drag.indicator.hidden = false;
    drag.indicator.style.cssText = `left: ${leftPx}px; top: ${lineY - 1}px; width: ${rootRect.right - leftPx}px;`;
  }
  return { target, orderedIds: [...before, drag.entryId, ...after] };
}

/**
 * Lets the rows of the editor at rootRef be dragged, by their grip or by
 * holding their glyph, to any editor's rows. Nothing moves on the page during
 * the drag: a line shows where the entry would land, and `onDrop` is told
 * where, to write it. `orderedIds` is the entry's new siblings as they read
 * after the drop, the entry among them. `storedHeight` is the levels an
 * entry's stored tree spans, which counts the children folded away that the
 * page doesn't show.
 */
export function useEntryDrag(
  rootRef: RefObject<HTMLElement | null>,
  storedHeight: (entryId: EntryID) => number,
  onDrop: (entryId: EntryID, target: MoveTarget, orderedIds: EntryID[]) => void,
) {
  const latestRef = useRef({ rootRef, storedHeight, onDrop });
  useEffect(() => {
    latestRef.current.storedHeight = storedHeight;
    latestRef.current.onDrop = onDrop;
  });

  useEffect(() => {
    const root = latestRef.current.rootRef.current;
    if (!root) return;
    let drag: Drag | null = null;
    // A press held until its row lifts ends in a click on the glyph it was
    // held on, which would otherwise tick the task or fold the row.
    let heldPress = false;
    function swallowHeldClick(event: MouseEvent) {
      if (!heldPress) return;
      heldPress = false;
      event.preventDefault();
      event.stopPropagation();
    }

    const sortable = Sortable.create(root, {
      draggable: "[data-entry-row]",
      // Only a row's lead drags, so the text keeps every press: a click places
      // the caret, a drag selects, and a long press on a touch screen selects a word.
      handle: "[data-entry-lead]",
      // The glyph must be held, so a tap still ticks or folds; a press on the
      // grip drags at once. See `notePress`.
      delay: HOLD_TO_DRAG_MS,
      touchStartThreshold: HOLD_SLOP_PX,
      // Styles the row the moment it lifts, before it has moved.
      chosenClass: "drag-chosen",
      forceFallback: true,
      fallbackOnBody: true,
      group: DRAG_GROUP,
      onChoose: () => {
        heldPress = true;
      },
      onStart: (event) => {
        const rows = shownRows(root);
        const tree = treeAt(
          rows,
          rows.findIndex((row) => row.element === event.item),
        );
        const top = tree[0];
        if (!top) return;

        const indicator = document.createElement("div");
        indicator.className =
          "pointer-events-none fixed z-50 h-0.5 rounded-full bg-accent ring-1 ring-bg";
        indicator.hidden = true;
        document.body.append(indicator);

        drag = {
          entryId: top.id,
          movingIds: new Set(tree.map((row) => row.id)),
          // Folded children count toward the nesting cap, and aren't rows on the page.
          height: Math.max(treeLevels(tree), latestRef.current.storedHeight(top.id)),
          indentPx:
            Number.parseFloat(getComputedStyle(document.documentElement).fontSize) * INDENT_REM,
          indicator,
          landing: null,
        };
      },
      onMove: (event, pointerEvent) => {
        if (drag) {
          drag.landing = landingFor(drag, event, pointerEvent);
          if (!drag.landing) drag.indicator.hidden = true;
        }
        // The rows are the editor's to move, once the drop is written.
        return false;
      },
      onEnd: () => {
        if (!drag) return;
        const { entryId, indicator, landing } = drag;
        drag = null;
        indicator.remove();
        if (landing) latestRef.current.onDrop(entryId, landing.target, landing.orderedIds);
      },
    });

    // Captured, so it runs before Sortable's own pointerdown on the editor reads the delay.
    function notePress(event: PointerEvent) {
      heldPress = false;
      const onGrip =
        event.target instanceof Element && event.target.closest("[data-drag-handle]") !== null;
      sortable.option("delay", onGrip ? 0 : HOLD_TO_DRAG_MS);
    }
    root.addEventListener("pointerdown", notePress, true);
    root.addEventListener("click", swallowHeldClick, true);

    return () => {
      drag?.indicator.remove();
      root.removeEventListener("pointerdown", notePress, true);
      root.removeEventListener("click", swallowHeldClick, true);
      sortable.destroy();
    };
  }, []);
}

import { save } from "@studio/app";
import { localDayFromKey, parseDayKey } from "@studio/utils";
import type { DayKey } from "@studio/utils";
import { useEffect, useRef } from "react";
import type { ReactNode, RefObject } from "react";
import Sortable from "sortablejs";
import type { EntryActions, MoveTarget } from "@studio/notebook-core/entries/entry-actions";
import {
  toggleStatus,
  toggleTaskStatus,
  treeHeight,
} from "@studio/notebook-core/entries/entry-model";
import type {
  Content,
  EntryNode,
  SiblingPosition,
} from "@studio/notebook-core/entries/entry-model";
import { parseEntryID } from "@studio/notebook-core/entries/entry-schema";
import type { Entry, EntryID, EntryKind } from "@studio/notebook-core/entries/entry-schema";
import { FoldBullet, MoodMark, NoteBullet, TaskCheckbox } from "./entry-glyph";
import { copyEntry } from "./entry-copy";
import { EntryRow } from "./entry-row";
import type { EntryTools } from "./entry-keys";
import { EntryToolbar } from "./entry-toolbar";
import { ExtractButton } from "../extract/extract-button";
import { extractInto } from "../extract/extraction";
import { rowEntryID } from "./row-entry-id";
import type { Editing, EntryList } from "./use-entry-editor";

/** Root, child, grandchild -- Tab stops indenting past this many levels. */
const MAX_NESTING_DEPTH = 3;

/** Long enough to tell a hold from a tap, short enough not to feel stuck. */
const HOLD_TO_DRAG_MS = 300;

/** How far a press may travel during the hold and still lift the row, rather than scroll or select. */
const HOLD_SLOP_PX = 4;

/** Every list, at every level of every day and of Pinned, shares one group, so entries drag between any of them. */
const DRAG_GROUP = "entries";

/**
 * The editor-owned editing and focus behavior, plus the placement actions this
 * area passes straight through -- taken from `EntryActions` rather than
 * restated, so a change to one of those signatures reaches both.
 */
export type EntryAreaActions = Pick<
  EntryActions,
  "moveEntry" | "indentEntry" | "outdentEntry" | "setCollapsed" | "setPinned" | "appendChildren"
> & {
  /** Where the edited entry's caret was when its row unmounted, for the row that replaces it. */
  keepCaret: (id: EntryID, caretOffset: number) => void;
  editText: (text: string) => void;
  editNow: (entry: Entry, transform: (content: Content) => Content) => void;
  /** Converts the edited entry; `text` replaces its text in the same edit, for a conversion typed as a prefix. */
  setKind: (entry: Entry, kind: EntryKind, text?: string) => void;
  commitEntry: () => void;
  deleteEdited: () => void;
  startEdit: (entry: Entry, caretOffset: number) => void;
  startEditById: (id: EntryID, caretOffset: number) => void;
  /** Commits the edited entry and opens the date picker for it. */
  pickDateFor: (entry: Entry) => void;
  /** Opens a new entry at the end of a day's top level, of the kind last chosen. */
  addEntryAtEnd: (date: Date) => void;
  addEntry: (
    date: Date,
    parentId: EntryID | null,
    kind: EntryKind,
    position: SiblingPosition,
  ) => void;
  splitEdited: (entry: Entry, keepText: string, partTexts: string[], caretOffset: number) => void;
  mergeEdited: (intoId: EntryID) => void;
};

type DragPreview = {
  entryId: EntryID;
  /** Levels the dragged entry and its descendants span, 1 for an entry with no children. */
  treeHeight: number;
  indicator: HTMLDivElement;
  originalIds: EntryID[];
  sourceList: HTMLElement;
  targetIds: EntryID[];
  targetList: HTMLElement;
  /** The lists offered the current pointer move, innermost first. */
  offered: Sortable.MoveEvent[];
};

/** How deep a list sits: 0 for a day's or Pinned's top level. */
function listDepth(list: HTMLElement): number {
  return Number(list.dataset.depth ?? 0);
}

function sameOrder(left: EntryID[], right: EntryID[]): boolean {
  return left.length === right.length && left.every((id, index) => id === right[index]);
}

/** Points the preview at the spot event hovers, or back at the start if the entry can't land there. */
function aimAt(preview: DragPreview, event: Sortable.MoveEvent) {
  // Landing inside its own subtree, or nesting past the limit, leaves the entry where it was.
  if (
    event.dragged.contains(event.to) ||
    listDepth(event.to) + preview.treeHeight > MAX_NESTING_DEPTH
  ) {
    preview.targetIds = preview.originalIds;
    preview.targetList = preview.sourceList;
    preview.indicator.hidden = true;
    return;
  }
  // Pinned's top level is in date order, not by rank, so a drop anywhere in it
  // only pins the entry, and no line marks a place.
  if (dropTarget(event.to)?.kind === "pinned") {
    preview.targetIds = [preview.entryId];
    preview.targetList = event.to;
    preview.indicator.hidden = true;
    return;
  }
  preview.indicator.hidden = false;

  const targetIds = entryIds(event.to).filter((id) => id !== preview.entryId);
  const relatedId = rowEntryID(event.related);
  const relatedIndex = relatedId ? targetIds.indexOf(relatedId) : -1;
  // An unknown neighbor means the pointer is past one end of the list.
  let targetIndex: number;
  if (relatedIndex !== -1) {
    targetIndex = relatedIndex + (event.willInsertAfter ? 1 : 0);
  } else {
    targetIndex = event.willInsertAfter ? targetIds.length : 0;
  }
  targetIds.splice(targetIndex, 0, preview.entryId);

  preview.targetIds = targetIds;
  preview.targetList = event.to;

  const listRect = event.to.getBoundingClientRect();
  // Hovering the list itself rather than a row puts the line at its top.
  let lineY: number;
  if (event.related === event.to) {
    lineY = listRect.top;
  } else {
    lineY = event.willInsertAfter ? event.relatedRect.bottom : event.relatedRect.top;
  }
  preview.indicator.style.cssText = `left: ${listRect.left}px; top: ${lineY - 1}px; width: ${listRect.width}px;`;
}

/** Wires a list up once and keeps its drop behavior current. */
function useSortableList(
  listRef: RefObject<HTMLUListElement | null>,
  onDrop: (entryId: EntryID, targetList: HTMLElement, orderedIds: EntryID[]) => void,
) {
  const latestRef = useRef({ listRef, onDrop });
  useEffect(() => {
    latestRef.current.onDrop = onDrop;
  });

  useEffect(() => {
    const list = latestRef.current.listRef.current;
    if (!list) return;
    let preview: DragPreview | null = null;
    // A press held until its row lifts ends in a click on that row, which
    // would otherwise open the entry for editing.
    let heldPress = false;
    function swallowHeldClick(event: MouseEvent) {
      if (!heldPress) return;
      heldPress = false;
      event.preventDefault();
      event.stopPropagation();
    }

    function removeIndicator() {
      preview?.indicator.remove();
    }

    const sortable = Sortable.create(list, {
      draggable: "li[data-id]",
      // The whole row drags once held, so a click or tap still edits, a swipe
      // still scrolls, and a mouse moving off early still selects text. A
      // press on the row's grip drags at once; see `notePress`.
      delay: HOLD_TO_DRAG_MS,
      touchStartThreshold: HOLD_SLOP_PX,
      // Styles the row the moment it lifts, before it has moved.
      chosenClass: "drag-chosen",
      forceFallback: true,
      // A nested list's ghost would otherwise be appended inside the row it is dragged out of.
      fallbackOnBody: true,
      group: DRAG_GROUP,
      // The text and toolbar of the entry being edited keep their own presses.
      filter: "textarea, [role=toolbar]",
      preventOnFilter: false,
      onChoose: () => {
        heldPress = true;
      },
      onStart: (event) => {
        const entryId = rowEntryID(event.item);
        if (!entryId) return;

        const indicator = document.createElement("div");
        indicator.className =
          "pointer-events-none fixed z-50 h-0.5 rounded-full bg-accent ring-1 ring-bg";
        document.body.append(indicator);

        const itemRect = event.item.getBoundingClientRect();
        const listRect = list.getBoundingClientRect();
        indicator.style.cssText = `left: ${listRect.left}px; top: ${itemRect.top - 1}px; width: ${listRect.width}px;`;

        const originalIds = entryIds(list);
        preview = {
          entryId,
          treeHeight: Number(event.item.dataset.treeHeight ?? 1),
          indicator,
          originalIds,
          sourceList: list,
          targetIds: originalIds,
          targetList: list,
          offered: [],
        };
      },
      onMove: (event) => {
        if (!preview) return false;
        // Sortable offers one pointer move to the innermost list under it and
        // then to each list around that one, since every offer here is refused.
        // Only the innermost should count, so wait until all have been offered.
        const current = preview;
        current.offered.push(event);
        if (current.offered.length === 1) {
          queueMicrotask(() => {
            const offered = current.offered;
            current.offered = [];
            const innermost = offered.find(
              (candidate) =>
                !offered.some((other) => other !== candidate && candidate.to.contains(other.to)),
            );
            if (innermost) aimAt(current, innermost);
          });
        }
        // Sortable must not reparent the real row until React receives the drop.
        return false;
      },
      onEnd: () => {
        if (!preview) return;
        const completed = preview;
        preview = null;
        completed.indicator.remove();

        if (
          completed.sourceList === completed.targetList &&
          sameOrder(completed.originalIds, completed.targetIds)
        ) {
          return;
        }
        latestRef.current.onDrop(completed.entryId, completed.targetList, completed.targetIds);
      },
    });

    // Captured, so it runs before Sortable's own pointerdown on the list reads the delay.
    // An outer list also sees a press on a nested row's grip, but Sortable
    // only lifts its own list's direct children, so that list ignores it.
    function notePress(event: PointerEvent) {
      heldPress = false;
      // The grip is a deliberate grab, so it lifts at once; anywhere else must be held.
      const onHandle =
        event.target instanceof Element && event.target.closest("[data-drag-handle]") !== null;
      sortable.option("delay", onHandle ? 0 : HOLD_TO_DRAG_MS);
    }
    list.addEventListener("pointerdown", notePress, true);
    list.addEventListener("click", swallowHeldClick, true);

    return () => {
      removeIndicator();
      list.removeEventListener("pointerdown", notePress, true);
      list.removeEventListener("click", swallowHeldClick, true);
      sortable.destroy();
    };
  }, []);
}

/**
 * Where a list files what lands in it -- read off the list itself, since a
 * drop can land in one a different entry area owns.
 */
function dropTarget(list: HTMLElement): MoveTarget | null {
  const { parentId, dayKey } = list.dataset;
  if (parentId !== undefined) {
    const id = parseEntryID(parentId);
    return id.ok ? { kind: "child", parentId: id.value } : null;
  }
  if (list.dataset.list === "pinned") return { kind: "pinned" };
  const day = parseDayKey(dayKey, "day key");
  return day.ok ? { kind: "day", date: localDayFromKey(day.value) } : null;
}

/** Only direct children are siblings; descendants belong to their own lists. */
function entryIds(list: HTMLElement): EntryID[] {
  return [...list.children].flatMap((item) => {
    if (!(item instanceof HTMLElement)) return [];
    const id = rowEntryID(item);
    return id ? [id] : [];
  });
}

type RowState = {
  /** What the row shows: the edit in progress if it is the one being edited, else what is stored. */
  content: Content;
  caretOffset: number | null;
  treeHeight: number;
  collapsed: boolean;
  showChildren: boolean;
  canIndent: boolean;
  canOutdent: boolean;
  canMerge: boolean;
  canExtract: boolean;
  canDelete: boolean;
  canCopy: boolean;
  canMoveToDate: boolean;
  canPin: boolean;
};

function rowState(
  node: EntryNode,
  editing: Editing | null,
  previousSibling: EntryNode | undefined,
  depth: number,
  list: EntryList,
): RowState {
  const edit = editing?.id === node.id ? editing : null;
  // The row's kind and status stay as stored, so a change made elsewhere shows while it's open.
  const content: Content = edit ? { ...node, text: edit.text } : node;
  const hasChildren = node.children.length > 0;
  const collapsed = hasChildren && node.collapsed;
  const height = treeHeight(node);
  return {
    content,
    caretOffset: edit ? edit.caretOffset : null,
    treeHeight: height,
    collapsed,
    showChildren: hasChildren && !collapsed,
    // Indenting moves the whole subtree down a level, so its deepest row must still fit.
    // Pinned's top level mixes days and leaves out unpinned roots, so the row
    // above isn't the root indenting would nest under.
    canIndent:
      depth + 1 + height <= MAX_NESTING_DEPTH &&
      previousSibling !== undefined &&
      !(list === "pinned" && depth === 0),
    canOutdent: node.parentId !== null,
    // Joining a row to the one above would strand its children, so a parent can't.
    canMerge: !hasChildren,
    // Any note with a level below it, so what's pulled out always has room to nest.
    canExtract: depth < MAX_NESTING_DEPTH - 1 && content.kind === "note",
    // There's no undo, so a row can't be deleted with its children in one tap.
    canDelete: !hasChildren,
    canCopy: content.text !== "" || hasChildren,
    // A child is filed with its root. An empty row is deleted when the picker
    // commits it, unless it has children to keep it.
    canMoveToDate: node.parentId === null && (content.text.trim() !== "" || hasChildren),
    canPin: node.parentId === null,
  };
}

/**
 * The mark a row leads with. A task's is its checkbox, which wears a ring while
 * folded; any other row with children is a fold toggle.
 */
function glyphFor(
  node: EntryNode,
  content: Content,
  collapsed: boolean,
  actions: EntryAreaActions,
): ReactNode {
  if (content.kind === "task") {
    return (
      <TaskCheckbox
        status={content.status}
        collapsed={collapsed}
        onToggle={() => actions.editNow(node, toggleStatus)}
      />
    );
  }
  if (node.children.length > 0) {
    return (
      <FoldBullet
        kind={content.kind}
        collapsed={collapsed}
        onToggle={() => save(actions.setCollapsed(node.id, !collapsed))}
      />
    );
  }
  if (content.kind === "mood") return <MoodMark />;
  return <NoteBullet />;
}

/**
 * Owns a complete interactive entry tree: its rows, keyboard nesting, and
 * every sortable list.
 */
export function EntryArea({
  dayKey,
  nodes,
  parentId = null,
  depth = 0,
  editing,
  actions,
  list,
}: {
  /** The day a day's top level files what's dropped in it under. */
  dayKey?: DayKey;
  nodes: EntryNode[];
  /** The nesting props default to the root level; only the recursive call sets them. */
  parentId?: EntryID | null;
  depth?: number;
  editing: Editing | null;
  actions: EntryAreaActions;
  list: EntryList;
}) {
  const listRef = useRef<HTMLUListElement>(null);
  const isRoot = parentId === null;

  useSortableList(listRef, (entryId, targetList, orderedIds) => {
    const target = dropTarget(targetList);
    if (target) save(actions.moveEntry(entryId, target, orderedIds));
  });

  function renderNode(node: EntryNode, index: number): ReactNode {
    const previousSibling = nodes[index - 1];
    const row = rowState(node, editing, previousSibling, depth, list);
    const current = row.content;
    const tools: EntryTools = {
      onSetKind: (kind, text) => actions.setKind(node, kind, text),
      onIndent: row.canIndent ? () => actions.indentEntry(node.id) : undefined,
      onOutdent: row.canOutdent ? () => actions.outdentEntry(node.id) : undefined,
      onSetCollapsed:
        node.children.length > 0
          ? (collapsed) => {
              if (collapsed !== row.collapsed) save(actions.setCollapsed(node.id, collapsed));
            }
          : undefined,
      onMoveToDate: row.canMoveToDate ? () => actions.pickDateFor(node) : undefined,
      onCopy: row.canCopy ? () => copyEntry(current.text, node.children) : undefined,
      onTogglePinned: row.canPin ? () => save(actions.setPinned(node.id, !node.pinned)) : undefined,
      onDelete: row.canDelete ? actions.deleteEdited : undefined,
      onToggleStatus: (status) =>
        actions.editNow(node, (content) => toggleTaskStatus(content, status)),
      onExtract:
        row.canExtract && current.text.trim() !== ""
          ? () => void extractInto(node.id, current.text, actions.appendChildren)
          : undefined,
    };

    // Pinned mixes days, so a new sibling is filed on the day of the row it is added beside.
    const date = localDayFromKey(node.date);

    return (
      <EntryRow
        key={node.id}
        id={node.id}
        treeHeight={row.treeHeight}
        content={current}
        caretOffset={row.caretOffset}
        onChangeText={actions.editText}
        onCommit={actions.commitEntry}
        onEnter={() =>
          actions.addEntry(date, node.parentId, current.kind, { kind: "after", entryId: node.id })
        }
        onEnterAbove={() =>
          actions.addEntry(
            date,
            node.parentId,
            current.kind,
            // In Pinned the row above can be from another day; then this row
            // is its day's first pinned one, and the start of the day sorts above it.
            previousSibling?.date === node.date
              ? { kind: "after", entryId: previousSibling.id }
              : { kind: "start" },
          )
        }
        onSplit={(keepText, partTexts, caretOffset) =>
          actions.splitEdited(node, keepText, partTexts, caretOffset)
        }
        onMergeInto={row.canMerge ? actions.mergeEdited : undefined}
        onFocusEntry={actions.startEditById}
        onCaretKept={(caretOffset) => actions.keepCaret(node.id, caretOffset)}
        onStartEdit={(caretOffset) => actions.startEdit(node, caretOffset)}
        glyph={glyphFor(node, current, row.collapsed, actions)}
        tools={tools}
        toolbar={
          row.caretOffset === null ? undefined : (
            <EntryToolbar
              content={current}
              collapsed={row.collapsed}
              pinned={node.pinned}
              tools={tools}
              extra={
                row.canExtract ? (
                  <ExtractButton entryId={node.id} onExtract={tools.onExtract} />
                ) : undefined
              }
            />
          )
        }
      >
        {row.showChildren ? (
          <EntryArea
            nodes={node.children}
            parentId={node.id}
            depth={depth + 1}
            editing={editing}
            actions={actions}
            list={list}
          />
        ) : null}
      </EntryRow>
    );
  }

  return (
    <ul
      ref={listRef}
      data-day-key={dayKey}
      data-list={isRoot ? list : undefined}
      data-parent-id={parentId ?? undefined}
      data-depth={depth}
      data-entry-root={isRoot ? "" : undefined}
      className={isRoot ? "min-h-8" : undefined}
    >
      {nodes.map(renderNode)}
    </ul>
  );
}

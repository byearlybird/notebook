import { localDayFromKey, parseDayKey } from "@studio/utils";
import type { DayKey } from "@studio/utils";
import { useEffect, useRef } from "react";
import type { ReactNode, RefObject } from "react";
import Sortable from "sortablejs";
import type { MoveTarget } from "../entries/entry-actions";
import { KIND_LABEL, tickedStatus, toggledStatus, treeHeight } from "../entries/entry-model";
import type { Content, EntryNode, SiblingPosition } from "../entries/entry-model";
import { parseEntryID } from "../entries/entry-schema";
import type { Entry, EntryID } from "../entries/entry-schema";
import { useEntryActions } from "../entries/use-notebook";
import { FoldBullet, NoteBullet, TaskCheckbox } from "./entry-glyph";
import { copyEntry } from "./entry-copy";
import { EntryRow } from "./entry-row";
import type { EntryTools } from "./entry-keys";
import { EntryToolbar } from "./entry-toolbar";
import { ExtractButton } from "../extract/extract-button";
import { extractInto } from "../extract/extraction";
import { rowEntryID } from "./row-entry-id";
import type { Editing, EntryCommand } from "./entry-commands";
import { useEditingOf } from "./use-entry-editor";
import type { EntryEditor, EntryList } from "./use-entry-editor";

/** Root, child, grandchild -- Tab stops indenting past this many levels. */
const MAX_NESTING_DEPTH = 3;

/** Long enough to tell a hold from a tap, short enough not to feel stuck. */
const HOLD_TO_DRAG_MS = 300;

/** How far a press may travel during the hold and still lift the row, rather than scroll or select. */
const HOLD_SLOP_PX = 4;

/** Every list, at every level of every day and of Pinned, shares one group, so entries drag between any of them. */
const DRAG_GROUP = "entries";

type Dispatch = (command: EntryCommand) => void;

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
  dispatch: Dispatch,
): ReactNode {
  if (content.kind === "task") {
    return (
      <TaskCheckbox
        status={content.status}
        collapsed={collapsed}
        onToggle={() =>
          dispatch({ kind: "setStatus", id: node.id, status: tickedStatus(content.status) })
        }
      />
    );
  }
  if (node.children.length > 0) {
    return (
      <FoldBullet
        collapsed={collapsed}
        onToggle={() => dispatch({ kind: "setCollapsed", id: node.id, collapsed: !collapsed })}
      />
    );
  }
  return <NoteBullet />;
}

/** One entry: its row, and under it the list of its children. Only this re-renders as its row is typed in. */
function EntryItem({
  node,
  previousSibling,
  depth,
  editor,
  onPickDate,
  list,
}: {
  node: EntryNode;
  /** The row above in the same list, if any. */
  previousSibling: EntryNode | undefined;
  depth: number;
  editor: EntryEditor;
  onPickDate: (entry: Entry) => void;
  list: EntryList;
}) {
  const { appendChildren } = useEntryActions();
  const editing = useEditingOf(editor, node.id);
  const { dispatch } = editor;
  const row = rowState(node, editing, previousSibling, depth, list);
  const current = row.content;
  const { id } = node;
  const tools: EntryTools = {
    onSetKind: (entryKind, text) => dispatch({ kind: "setKind", id, entryKind, text }),
    onIndent: row.canIndent ? () => dispatch({ kind: "indent", id }) : undefined,
    onOutdent: row.canOutdent ? () => dispatch({ kind: "outdent", id }) : undefined,
    onSetCollapsed:
      node.children.length > 0
        ? (collapsed) => {
            if (collapsed !== row.collapsed) dispatch({ kind: "setCollapsed", id, collapsed });
          }
        : undefined,
    onMoveToDate: row.canMoveToDate ? () => onPickDate(node) : undefined,
    onCopy: row.canCopy ? () => copyEntry(current.text, node.children) : undefined,
    onTogglePinned: row.canPin
      ? () => dispatch({ kind: "setPinned", id, pinned: !node.pinned })
      : undefined,
    onDelete: row.canDelete ? () => dispatch({ kind: "delete", id }) : undefined,
    onToggleStatus: (status) => {
      if (current.kind !== "task") return;
      dispatch({ kind: "setStatus", id, status: toggledStatus(current.status, status) });
    },
    onExtract:
      row.canExtract && current.text.trim() !== ""
        ? () => void extractInto(id, current.text, appendChildren)
        : undefined,
  };

  // Pinned mixes days, so a new sibling is filed on the day of the row it is added beside.
  const date = localDayFromKey(node.date);
  const addBeside = (position: SiblingPosition) =>
    dispatch({
      kind: "add",
      date,
      parentId: node.parentId,
      entryKind: current.kind,
      position,
    });

  return (
    <EntryRow
      id={id}
      treeHeight={row.treeHeight}
      content={current}
      caretOffset={row.caretOffset}
      onChangeText={(text) => dispatch({ kind: "type", text })}
      onCommit={() => dispatch({ kind: "blur", id })}
      onEnter={() => addBeside({ kind: "after", entryId: id })}
      onEnterAbove={() =>
        addBeside(
          // In Pinned the row above can be from another day; then this row
          // is its day's first pinned one, and the start of the day sorts above it.
          previousSibling?.date === node.date
            ? { kind: "after", entryId: previousSibling.id }
            : { kind: "start" },
        )
      }
      onSplit={(keepText, partTexts, caretOffset) =>
        dispatch({ kind: "split", id, keepText, partTexts, caretOffset })
      }
      onMergeInto={row.canMerge ? (intoId) => dispatch({ kind: "merge", id, intoId }) : undefined}
      onFocusEntry={(entryId, caretOffset) => dispatch({ kind: "open", id: entryId, caretOffset })}
      onCaretKept={(caretOffset) => dispatch({ kind: "keepCaret", id, caretOffset })}
      onStartEdit={(caretOffset) => dispatch({ kind: "open", id, caretOffset })}
      glyph={glyphFor(node, current, row.collapsed, dispatch)}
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
          editor={editor}
          onPickDate={onPickDate}
          list={list}
        />
      ) : null}
    </EntryRow>
  );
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
  editor,
  onPickDate,
  list,
}: {
  /** The day a day's top level files what's dropped in it under. */
  dayKey?: DayKey;
  nodes: EntryNode[];
  /** The nesting props default to the root level; only the recursive call sets them. */
  parentId?: EntryID | null;
  depth?: number;
  editor: EntryEditor;
  /** Opens the view's date picker for a top-level entry. */
  onPickDate: (entry: Entry) => void;
  list: EntryList;
}) {
  const listRef = useRef<HTMLUListElement>(null);
  const isRoot = parentId === null;

  useSortableList(listRef, (entryId, targetList, orderedIds) => {
    const target = dropTarget(targetList);
    if (target) editor.dispatch({ kind: "move", entryId, target, orderedIds });
  });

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
      {nodes.map((node, index) => (
        <EntryItem
          key={node.id}
          node={node}
          previousSibling={nodes[index - 1]}
          depth={depth}
          editor={editor}
          onPickDate={onPickDate}
          list={list}
        />
      ))}
      {dayKey !== undefined && nodes.length === 0 ? (
        <NotePlaceholder
          onStart={() =>
            editor.dispatch({
              kind: "add",
              date: localDayFromKey(dayKey),
              parentId: null,
              entryKind: "note",
              position: { kind: "end" },
            })
          }
        />
      ) : null}
    </ul>
  );
}

/**
 * An empty day's first row, before it exists: tapping it adds a note there.
 * Without `data-id` it is neither dragged nor counted among the list's
 * entries, so a drop onto an empty day still lands in the list.
 */
function NotePlaceholder({ onStart }: { onStart: () => void }) {
  return (
    <li className="-mx-2">
      {/* Lines up with `EntryRow`'s glyph and text, so the note opens in place. */}
      <button
        type="button"
        aria-label="Add note"
        className="flex w-full cursor-text items-start gap-2 rounded-detail pl-2 text-left opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
        onClick={onStart}
      >
        <NoteBullet />
        <span className="min-w-0 flex-1 px-1 py-1 text-body text-text-disabled">
          {KIND_LABEL.note}
        </span>
      </button>
    </li>
  );
}

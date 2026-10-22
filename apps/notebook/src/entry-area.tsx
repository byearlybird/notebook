import { localDayFromKey } from "@studio/utils";
import { useEffect, useRef } from "react";
import type { ReactNode, RefObject } from "react";
import Sortable from "sortablejs";
import type { EntryActions, MoveTarget } from "./entries/entry-actions.ts";
import { toggleStatus } from "./entries/entry-model.ts";
import type { Content, EntryNode, SiblingPosition } from "./entries/entry-model.ts";
import { parseEntryID } from "./entries/entry-schema.ts";
import type { Entry, EntryID, EntryKind, EntryPeriod } from "./entries/entry-schema.ts";
import { FoldBullet, MoodMark, NoteBullet, TaskCheckbox } from "./entry-glyph.tsx";
import { EntryRow } from "./entry-row.tsx";
import { ExtractButton } from "./extract/extract-button.tsx";
import { rowEntryID } from "./row-entry-id.ts";
import type { Editing } from "./use-entry-editor.ts";

/** Root, child, grandchild -- Tab stops indenting past this many levels. */
const MAX_NESTING_DEPTH = 3;

/** Long enough to tell a hold from a tap, short enough not to feel stuck. */
const HOLD_TO_DRAG_MS = 300;

/** How far a press may travel during the hold and still lift the row, rather than scroll or select. */
const HOLD_SLOP_PX = 4;

/** Every list, at every level of every day and the week, shares one group, so entries drag between any of them. */
const DRAG_GROUP = "entries";

/**
 * The editor-owned editing and focus behavior, plus the placement actions this
 * area passes straight through -- taken from `EntryActions` rather than
 * restated, so a change to one of those signatures reaches both.
 */
export type EntryAreaActions = Pick<
  EntryActions,
  "moveEntry" | "indentEntry" | "outdentEntry" | "setCollapsed"
> & {
  /** Where the edited entry's caret was when its row unmounted, for the row that replaces it. */
  keepCaret: (id: EntryID, caretOffset: number) => void;
  editText: (text: string) => void;
  editNow: (entry: Entry, transform: (content: Content) => Content) => void;
  /** Converts the edited entry; `text` replaces its text in the same edit, for a conversion typed as a prefix. */
  setKind: (kind: EntryKind, text?: string) => void;
  commitEntry: () => void;
  deleteEdited: () => void;
  startEdit: (entry: Entry, caretOffset: number) => void;
  startEditById: (id: EntryID, caretOffset: number) => void;
  /** Opens a new entry at the end of a day's or week's top level, of the kind last chosen. */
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

/** How deep a list sits: 0 for a day's or week's top level. */
function listDepth(list: HTMLElement): number {
  return Number(list.dataset.depth ?? 0);
}

function treeHeight(item: HTMLElement, depth: number): number {
  const nested = [...item.querySelectorAll<HTMLElement>("ul[data-depth]")].map(listDepth);
  return Math.max(depth, ...nested) - depth + 1;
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
          treeHeight: treeHeight(event.item, listDepth(list)),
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
  const { parentId, dayKey, period } = list.dataset;
  if (parentId !== undefined) {
    const id = parseEntryID(parentId);
    return id.ok ? { kind: "child", parentId: id.value } : null;
  }
  if (!dayKey || (period !== "day" && period !== "week")) return null;
  return { kind: "root", date: localDayFromKey(dayKey), period };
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
  collapsed: boolean;
  showChildren: boolean;
  canIndent: boolean;
  canOutdent: boolean;
  canMerge: boolean;
  canExtract: boolean;
  canDelete: boolean;
};

function rowState(
  node: EntryNode,
  editing: Editing | null,
  previousSibling: EntryNode | undefined,
  depth: number,
): RowState {
  const edit = editing?.id === node.id ? editing : null;
  const content = edit ? edit.content : node;
  const hasChildren = node.children.length > 0;
  // A task always shows its children, so converting a folded note or mood to
  // a task unfolds it without touching what is stored.
  const collapsed = content.kind !== "task" && hasChildren && node.collapsed;
  return {
    content,
    caretOffset: edit ? edit.caretOffset : null,
    collapsed,
    showChildren: hasChildren && !collapsed,
    canIndent: depth < MAX_NESTING_DEPTH - 1 && previousSibling !== undefined,
    canOutdent: node.parentId !== null,
    // Joining a row to the one above would strand its children, so a parent can't.
    canMerge: !hasChildren,
    // Any note with a level below it, so what's pulled out always has room to nest.
    canExtract: depth < MAX_NESTING_DEPTH - 1 && content.kind === "note",
    // There's no undo, so a row can't be deleted with its children in one tap.
    canDelete: !hasChildren,
  };
}

/** The mark a row leads with; any row with children but a task's is a fold toggle. */
function glyphFor(
  node: EntryNode,
  content: Content,
  collapsed: boolean,
  actions: EntryAreaActions,
): ReactNode {
  if (content.kind === "task") {
    return (
      <TaskCheckbox status={content.status} onToggle={() => actions.editNow(node, toggleStatus)} />
    );
  }
  if (node.children.length > 0) {
    return (
      <FoldBullet
        kind={content.kind}
        collapsed={collapsed}
        onToggle={() => void actions.setCollapsed(node.id, !collapsed)}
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
  date,
  dayKey,
  nodes,
  parentId = null,
  depth = 0,
  editing,
  actions,
  period,
}: {
  date: Date;
  dayKey?: string;
  nodes: EntryNode[];
  /** The nesting props default to the root level; only the recursive call sets them. */
  parentId?: EntryID | null;
  depth?: number;
  editing: Editing | null;
  actions: EntryAreaActions;
  period: EntryPeriod;
}) {
  const listRef = useRef<HTMLUListElement>(null);
  const isRoot = parentId === null;

  useSortableList(listRef, (entryId, targetList, orderedIds) => {
    const target = dropTarget(targetList);
    if (target) void actions.moveEntry(entryId, target, orderedIds);
  });

  function renderNode(node: EntryNode, index: number): ReactNode {
    const previousSibling = nodes[index - 1];
    const row = rowState(node, editing, previousSibling, depth);
    const current = row.content;

    return (
      <EntryRow
        key={node.id}
        id={node.id}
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
            previousSibling ? { kind: "after", entryId: previousSibling.id } : { kind: "start" },
          )
        }
        onSplit={(keepText, partTexts, caretOffset) =>
          actions.splitEdited(node, keepText, partTexts, caretOffset)
        }
        onMergeInto={row.canMerge ? actions.mergeEdited : undefined}
        onFocusEntry={actions.startEditById}
        onIndent={row.canIndent ? () => actions.indentEntry(node.id) : undefined}
        onOutdent={row.canOutdent ? () => actions.outdentEntry(node.id) : undefined}
        onDelete={row.canDelete ? actions.deleteEdited : undefined}
        onCaretKept={(caretOffset) => actions.keepCaret(node.id, caretOffset)}
        onSetKind={actions.setKind}
        onStartEdit={(caretOffset) => actions.startEdit(node, caretOffset)}
        glyph={glyphFor(node, current, row.collapsed, actions)}
        toolbarExtra={
          row.canExtract ? <ExtractButton entryId={node.id} text={current.text} /> : undefined
        }
      >
        {row.showChildren ? (
          <EntryArea
            date={date}
            nodes={node.children}
            parentId={node.id}
            depth={depth + 1}
            editing={editing}
            actions={actions}
            period={period}
          />
        ) : null}
      </EntryRow>
    );
  }

  return (
    <ul
      ref={listRef}
      data-day-key={dayKey}
      data-period={isRoot ? period : undefined}
      data-parent-id={parentId ?? undefined}
      data-depth={depth}
      data-entry-root={isRoot ? "" : undefined}
      className={isRoot ? "min-h-8" : undefined}
    >
      {nodes.map(renderNode)}
    </ul>
  );
}

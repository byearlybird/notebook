import { localDayFromKey } from "@studio/utils";
import { useEffect, useRef } from "react";
import type { ReactNode, RefObject } from "react";
import Sortable from "sortablejs";
import type { EntryActions, MoveTarget } from "./entries/entry-actions.ts";
import { toggleStatus, withKind } from "./entries/entry-model.ts";
import type { Content, Draft, DraftPosition, EntryNode } from "./entries/entry-model.ts";
import { parseEntryID } from "./entries/entry-schema.ts";
import type { Entry, EntryID, EntryKind, EntryPeriod } from "./entries/entry-schema.ts";
import { FoldBullet, MoodMark, NoteBullet, TaskCheckbox } from "./entry-glyph.tsx";
import { EntryRow } from "./entry-row.tsx";
import { ExtractButton } from "./extract/extract-button.tsx";
import { rowEntryID } from "./row-entry-id.ts";

/** Root, child, grandchild -- Tab stops indenting past this many levels. */
const MAX_NESTING_DEPTH = 3;

/** Long enough to tell a hold from a tap, short enough not to feel stuck. */
const HOLD_TO_DRAG_MS = 300;

/** How far a press may travel during the hold and still lift the row, rather than scroll or select. */
const HOLD_SLOP_PX = 4;

/** Every list, at every level of every day and the week, shares one group, so entries drag between any of them. */
const DRAG_GROUP = "entries";

/**
 * The editor-owned draft and focus behavior, plus the placement actions this
 * area passes straight through -- taken from `EntryActions` rather than
 * restated, so a change to one of those signatures reaches both.
 */
export type EntryAreaActions = Pick<
  EntryActions,
  "moveEntry" | "indentEntry" | "outdentEntry" | "setCollapsed"
> & {
  editText: (text: string) => void;
  editNow: (entry: Entry, transform: (content: Content) => Content) => void;
  commitEntry: () => void;
  startEdit: (entry: Entry) => void;
  startEditById: (id: EntryID) => void;
  /** Opens a draft at the end of a day's or week's top level. */
  startDraft: (date: Date) => void;
  /** Opens a draft right below entry, as its sibling and of its kind. */
  startDraftAfter: (date: Date, entry: Entry) => void;
  continueDraft: () => void;
  settleDraft: () => void;
  cancelDraft: () => void;
  changeDraftText: (text: string) => void;
  setDraftKind: (kind: EntryKind, text?: string) => void;
  placeDraft: (date: Date, parentId: EntryID | null, position: DraftPosition) => void;
  toggleDraftStatus: () => void;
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
    function notePress() {
      heldPress = false;
    }
    function swallowHeldClick(event: MouseEvent) {
      if (!heldPress) return;
      heldPress = false;
      event.preventDefault();
      event.stopPropagation();
    }
    list.addEventListener("pointerdown", notePress, true);
    list.addEventListener("click", swallowHeldClick, true);

    function removeIndicator() {
      preview?.indicator.remove();
    }

    const sortable = Sortable.create(list, {
      draggable: "li[data-id]",
      // The whole row drags once held, so a click or tap still edits, a swipe
      // still scrolls, and a mouse moving off early still selects text.
      delay: HOLD_TO_DRAG_MS,
      touchStartThreshold: HOLD_SLOP_PX,
      // Styles the row the moment it lifts, before it has moved.
      chosenClass: "drag-chosen",
      forceFallback: true,
      // A nested list's ghost would otherwise be appended inside the row it is dragged out of.
      fallbackOnBody: true,
      group: DRAG_GROUP,
      // The draft row, and the text and toolbar of the entry being edited, keep their own presses.
      filter: "li:not([data-id]), textarea, [role=toolbar]",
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

/**
 * Owns a complete interactive entry tree: saved rows, the draft's position
 * within that tree, keyboard nesting, and every sortable list.
 */
export function EntryArea({
  date,
  dayKey,
  nodes,
  parentId = null,
  outdentParentId = null,
  depth = 0,
  editing,
  draft,
  actions,
  period,
}: {
  date: Date;
  dayKey?: string;
  nodes: EntryNode[];
  /** The nesting props default to the root level; only the recursive call sets them. */
  parentId?: EntryID | null;
  outdentParentId?: EntryID | null;
  depth?: number;
  editing: Entry | null;
  draft: Draft | null;
  actions: EntryAreaActions;
  period: EntryPeriod;
}) {
  const listRef = useRef<HTMLUListElement>(null);
  const isRoot = parentId === null;

  useSortableList(listRef, (entryId, targetList, orderedIds) => {
    const target = dropTarget(targetList);
    if (target) void actions.moveEntry(entryId, target, orderedIds);
  });

  const draftHere = draft?.parentId === parentId ? draft : null;
  const draftPosition = draftHere?.position;
  // A draft placed after a row this list no longer shows falls back to the end.
  const draftAfterId =
    draftPosition?.kind === "after" && nodes.some((node) => node.id === draftPosition.entryId)
      ? draftPosition.entryId
      : null;

  function renderNode(node: EntryNode, index: number): ReactNode {
    const isEditing = editing?.id === node.id;
    const current = isEditing ? editing : node;
    const hasDraftChild = draft?.parentId === node.id;
    const previousSibling = nodes[index - 1];
    const canIndent = depth < MAX_NESTING_DEPTH - 1 && previousSibling !== undefined;
    const canOutdent = parentId !== null;
    // A task always shows its children, so converting a folded note or mood to
    // a task unfolds it without touching what is stored.
    const foldable = current.kind !== "task" && node.children.length > 0;
    const collapsed = foldable && node.collapsed && !hasDraftChild;

    let glyph: ReactNode;
    if (current.kind === "task") {
      glyph = (
        <TaskCheckbox
          status={current.status}
          onToggle={() => actions.editNow(node, toggleStatus)}
        />
      );
    } else if (foldable) {
      glyph = (
        <FoldBullet
          kind={current.kind}
          collapsed={collapsed}
          onToggle={() => void actions.setCollapsed(node.id, !collapsed)}
        />
      );
    } else if (current.kind === "mood") {
      glyph = <MoodMark />;
    } else {
      glyph = <NoteBullet />;
    }

    return (
      <EntryRow
        key={node.id}
        id={node.id}
        content={current}
        editing={isEditing}
        onChangeText={actions.editText}
        onCommit={actions.commitEntry}
        // The editing snapshot keeps the parent it had when editing began, and
        // Tab or Shift+Tab since may have moved the row, so placement is the live row's.
        onEnter={() => actions.startDraftAfter(date, { ...current, parentId: node.parentId })}
        onFocusEntry={actions.startEditById}
        onIndent={canIndent ? () => actions.indentEntry(node.id) : undefined}
        onOutdent={canOutdent ? () => actions.outdentEntry(node.id) : undefined}
        onSetKind={(kind, text) =>
          actions.editNow(node, (content) =>
            withKind(text === undefined ? content : { ...content, text }, kind),
          )
        }
        onStartEdit={() => actions.startEdit(node)}
        glyph={glyph}
        toolbarExtra={
          // Top-level notes only, so what's pulled out always has a level to nest in
          depth === 0 && current.kind === "note" ? (
            <ExtractButton entryId={node.id} text={current.text} />
          ) : undefined
        }
      >
        {(node.children.length > 0 && !collapsed) || hasDraftChild ? (
          <EntryArea
            date={date}
            nodes={node.children}
            parentId={node.id}
            outdentParentId={node.parentId}
            depth={depth + 1}
            editing={editing}
            draft={draft}
            actions={actions}
            period={period}
          />
        ) : null}
      </EntryRow>
    );
  }

  function renderDraft(current: Draft): ReactNode {
    // Tab nests under the row the draft follows, as it would for a saved row there.
    const previousId = draftAfterId ?? nodes.at(-1)?.id ?? null;
    let glyph: ReactNode;
    if (current.content.kind === "task") {
      glyph = <TaskCheckbox status={current.content.status} onToggle={actions.toggleDraftStatus} />;
    } else if (current.content.kind === "mood") {
      glyph = <MoodMark />;
    } else {
      glyph = <NoteBullet />;
    }
    return (
      <EntryRow
        key="draft"
        editing
        content={current.content}
        onCancel={actions.cancelDraft}
        onChangeText={actions.changeDraftText}
        onCommit={actions.settleDraft}
        onEnter={actions.continueDraft}
        onFocusEntry={actions.startEditById}
        onIndent={
          previousId !== null && depth < MAX_NESTING_DEPTH - 1
            ? () => {
                // Unfolded now rather than when the draft settles, so the row never blinks out.
                void actions.setCollapsed(previousId, false);
                actions.placeDraft(date, previousId, { kind: "end" });
              }
            : undefined
        }
        onOutdent={
          parentId !== null
            ? () => actions.placeDraft(date, outdentParentId, { kind: "after", entryId: parentId })
            : undefined
        }
        onSetKind={actions.setDraftKind}
        glyph={glyph}
      />
    );
  }

  // One array, so the draft row keeps its identity, and its focus, wherever it sits.
  const rows = nodes.flatMap((node, index) =>
    draftHere && node.id === draftAfterId
      ? [renderNode(node, index), renderDraft(draftHere)]
      : [renderNode(node, index)],
  );
  if (draftHere && draftAfterId === null) rows.push(renderDraft(draftHere));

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
      {rows}
    </ul>
  );
}

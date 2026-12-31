import { memo, useEffect, useEffectEvent, useRef } from "react";
import type { ReactNode, RefObject } from "react";
import Sortable from "sortablejs";
import { DayKeySchema, localDayFromKey } from "../utils/date";
import type { DayKey } from "../utils/date";
import { copyText } from "../utils/copy-text";
import type { MoveTarget } from "../libs/entries/entry-actions";
import { KIND_LABEL, tickedStatus, treeHeight } from "../libs/entries/entry-model";
import type { Content, EntryNode } from "../libs/entries/entry-model";
import type { Entry, EntryID } from "../libs/entries/entry-schema";
import { FoldButton, NoteBullet, TaskCheckbox } from "./entry-glyph";
import { copiedText } from "../libs/entries/entry-copy";
import { EntryRow } from "./entry-row";
import { EntryToolbar } from "./entry-toolbar";
import type { EntryTools } from "./entry-toolbar";
import type { EntryCommand } from "../libs/entries/entry-commands";
import { useEditingOf, useSelectedOf } from "./use-entry-editor";
import type { EntryEditor } from "./use-entry-editor";
import {
  canCopy,
  canDelete,
  canFold,
  canLift,
  canMoveToDay,
  canNest,
  canPin,
  MAX_NESTING_DEPTH,
} from "../libs/entries/visible-rows";

const HOLD_TO_DRAG_MS = 300;

const HOLD_SLOP_PX = 4;

const DRAG_GROUP = "entries";

type Dispatch = (command: EntryCommand) => boolean;

type DragPreview = {
  entryId: EntryID;
  treeHeight: number;
  indicator: HTMLDivElement;
  originalIds: EntryID[];
  sourceList: HTMLElement;
  targetIds: EntryID[];
  targetList: HTMLElement;
  offered: Sortable.MoveEvent[];
};

function listDepth(list: HTMLElement): number {
  return Number(list.dataset.depth ?? 0);
}

function sameOrder(left: EntryID[], right: EntryID[]): boolean {
  return left.length === right.length && left.every((id, index) => id === right[index]);
}

function aimAt(preview: DragPreview, event: Sortable.MoveEvent) {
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
  const relatedId = event.related.dataset.id;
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
  let lineY: number;
  if (event.related === event.to) {
    lineY = listRect.top;
  } else {
    lineY = event.willInsertAfter ? event.relatedRect.bottom : event.relatedRect.top;
  }
  preview.indicator.style.cssText = `left: ${listRect.left}px; top: ${lineY - 1}px; width: ${listRect.width}px;`;
}

function useSortableList(
  listRef: RefObject<HTMLUListElement | null>,
  onDrop: (entryId: EntryID, targetList: HTMLElement, orderedIds: EntryID[]) => void,
) {
  const drop = useEffectEvent(onDrop);

  useEffect(() => {
    const list = listRef.current;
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

    const sortable = Sortable.create(list, {
      draggable: "li[data-id]",
      // The whole row drags once held, so a click or tap still edits, a swipe
      // still scrolls, and a mouse moving off early still selects text. A
      // mouse press on the row's bullet or checkbox drags at once; see `notePress`.
      delay: HOLD_TO_DRAG_MS,
      // A click on a checkbox may slip a little without becoming a drag.
      fallbackTolerance: HOLD_SLOP_PX,
      touchStartThreshold: HOLD_SLOP_PX,
      chosenClass: "drag-chosen",
      forceFallback: true,
      // A nested list's ghost would otherwise be appended inside the row it is dragged out of.
      fallbackOnBody: true,
      group: DRAG_GROUP,
      filter: "textarea, [role=toolbar]",
      preventOnFilter: false,
      onChoose: () => {
        // A press on the handle is chosen at once, and may yet be a click on the checkbox.
        heldPress = sortable.option("delay") !== 0;
      },
      onStart: (event) => {
        heldPress = true;
        const entryId = event.item.dataset.id;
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
        drop(completed.entryId, completed.targetList, completed.targetIds);
      },
    });

    // Captured, so it runs before Sortable's own pointerdown on the list reads the delay.
    // An outer list also sees a press on a nested row's handle, but Sortable
    // only lifts its own list's direct children, so that list ignores it.
    function notePress(event: PointerEvent) {
      heldPress = false;
      const onHandle =
        event.target instanceof Element && event.target.closest("[data-drag-handle]") !== null;
      // A finger there may be starting a scroll, so it has to hold like anywhere else.
      const dragsAtOnce = onHandle && event.pointerType === "mouse";
      sortable.option("delay", dragsAtOnce ? 0 : HOLD_TO_DRAG_MS);
    }
    list.addEventListener("pointerdown", notePress, true);
    list.addEventListener("click", swallowHeldClick, true);

    return () => {
      preview?.indicator.remove();
      list.removeEventListener("pointerdown", notePress, true);
      list.removeEventListener("click", swallowHeldClick, true);
      sortable.destroy();
    };
  }, [listRef]);
}

/** Read off the list itself, since a drop can land in one a different entry area owns. */
function dropTarget(list: HTMLElement): MoveTarget | null {
  const { parentId, dayKey } = list.dataset;
  if (parentId !== undefined) return { kind: "child", parentId };
  const day = DayKeySchema.safeParse(dayKey);
  return day.success ? { kind: "day", date: localDayFromKey(day.data) } : null;
}

function entryIds(list: HTMLElement): EntryID[] {
  return [...list.children].flatMap((item) => {
    if (!(item instanceof HTMLElement)) return [];
    const id = item.dataset.id;
    return id ? [id] : [];
  });
}

function glyphFor(id: EntryID, content: Content, dispatch: Dispatch): ReactNode {
  if (content.kind === "note") return <NoteBullet />;
  return (
    <TaskCheckbox
      status={content.status}
      onToggle={() => dispatch({ kind: "setStatus", id, status: tickedStatus(content.status) })}
    />
  );
}

function EntryItem({
  node,
  previousSibling,
  depth,
  editor,
  onPickDate,
}: {
  node: EntryNode;
  previousSibling: EntryNode | undefined;
  depth: number;
  editor: EntryEditor;
  onPickDate: (entry: Entry) => void;
}) {
  const editing = useEditingOf(editor, node.id);
  const selected = useSelectedOf(editor, node.id);
  const { dispatch } = editor;
  const current: Content = editing ? { ...node, text: editing.text } : node;
  const caret = editing ? editing.caret : null;
  const row = {
    depth,
    treeHeight: treeHeight(node),
    hasSiblingAbove: previousSibling !== undefined,
  };
  const collapsed = canFold(row) && node.collapsed;
  const { id } = node;
  const tools: EntryTools = {
    onSetKind: (entryKind) => dispatch({ kind: "setKind", id, entryKind }),
    onIndent: canNest(row) ? () => dispatch({ kind: "indent", id }) : undefined,
    onOutdent: canLift(row) ? () => dispatch({ kind: "outdent", id }) : undefined,
    onSetCollapsed: canFold(row)
      ? (toCollapsed) => dispatch({ kind: "setCollapsed", id, collapsed: toCollapsed })
      : undefined,
    onMoveToDate: canMoveToDay(row, current.text) ? () => onPickDate(node) : undefined,
    onCopy: canCopy(row, current.text)
      ? () => copyText(copiedText(current, node.children))
      : undefined,
    onTogglePinned: canPin(row)
      ? () => dispatch({ kind: "setPinned", id, pinned: !node.pinned })
      : undefined,
    onDelete: canDelete(row) ? () => dispatch({ kind: "delete", id }) : undefined,
  };

  return (
    <EntryRow
      entry={node}
      text={current.text}
      treeHeight={row.treeHeight}
      caret={caret}
      selected={selected}
      nestRoom={MAX_NESTING_DEPTH - 1 - depth}
      dispatch={dispatch}
      onCopy={tools.onCopy}
      onMoveToDate={tools.onMoveToDate}
      glyph={glyphFor(id, current, dispatch)}
      foldButton={
        canFold(row) ? (
          <FoldButton
            collapsed={collapsed}
            onToggle={() => dispatch({ kind: "setCollapsed", id, collapsed: !collapsed })}
          />
        ) : undefined
      }
      toolbar={
        caret === null ? undefined : (
          <EntryToolbar
            content={current}
            collapsed={collapsed}
            pinned={node.pinned}
            tools={tools}
          />
        )
      }
    >
      {canFold(row) && !collapsed ? (
        <EntryArea
          nodes={node.children}
          parentId={node.id}
          depth={depth + 1}
          editor={editor}
          onPickDate={onPickDate}
        />
      ) : null}
    </EntryRow>
  );
}

/**
 * Memoized because a day renders again for its habits, and a row for each key typed, neither of
 * which changes the entries inside. Its props must stay stable.
 */
export const EntryArea = memo(function EntryArea({
  dayKey,
  nodes,
  parentId = null,
  depth = 0,
  editor,
  onPickDate,
}: {
  dayKey?: DayKey;
  nodes: EntryNode[];
  parentId?: EntryID | null;
  depth?: number;
  editor: EntryEditor;
  onPickDate: (entry: Entry) => void;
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
      data-parent-id={parentId ?? undefined}
      data-depth={depth}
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
        />
      ))}
      {dayKey !== undefined && nodes.length === 0 ? (
        <NotePlaceholder
          onStart={() => editor.dispatch({ kind: "add", date: localDayFromKey(dayKey) })}
        />
      ) : null}
    </ul>
  );
});

/**
 * Without `data-id` it is neither dragged nor counted among the list's entries, so a drop onto an
 * empty day still lands in the list.
 */
function NotePlaceholder({ onStart }: { onStart: () => void }) {
  return (
    <li className="-mx-2">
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

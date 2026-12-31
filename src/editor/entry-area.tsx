import { memo, useEffect, useEffectEvent, useRef } from "react";
import type { RefObject } from "react";
import Sortable from "sortablejs";
import { DayKeySchema, localDayFromKey } from "../utils/date";
import type { DayKey } from "../utils/date";
import type { MoveTarget } from "../libs/entries/entry-actions";
import { KIND_LABEL, treeHeight } from "../libs/entries/entry-model";
import type { Content, EntryNode } from "../libs/entries/entry-model";
import type { EntryID } from "../libs/entries/entry-schema";
import { FoldButton, NoteBullet, PinButton, TaskCheckbox } from "./entry-glyph";
import { copiedText } from "../libs/entries/entry-copy";
import { copyText } from "../utils/copy-text";
import { EntryMenu } from "./entry-menu";
import { EntryRow } from "./entry-row";
import { EntryToolbar } from "./entry-toolbar";
import { useEditingOf, useIsSelecting, useSelectedOf } from "./use-entry-editor";
import type { EntryEditor } from "./use-entry-editor";
import { canFold, canLift, canNest, canPin, MAX_NESTING_DEPTH } from "../libs/entries/visible-rows";
import { textOf } from "../libs/entries/rich-text";
import { platform } from "../platform/platform";

const HOLD_TO_DRAG_MS = 300;

const HOLD_SLOP_PX = 4;

const DRAG_GROUP = "entries";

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
  onHold: (entryId: EntryID) => void,
) {
  const drop = useEffectEvent(onDrop);
  const hold = useEffectEvent(onHold);

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    let preview: DragPreview | null = null;
    // A press held until its row lifts either drags it or, let go in place, selects it. It may
    // still end in a click on that row, which would otherwise open the entry for editing.
    let heldPress = false;
    const swallowHeldClick = (event: MouseEvent) => {
      if (!heldPress || !(event.target instanceof Node)) return;
      if (!list.contains(event.target)) return;
      heldPress = false;
      event.preventDefault();
      event.stopPropagation();
    };

    const sortable = Sortable.create(list, {
      draggable: "li[data-id]",
      // The whole row drags once held, so a click or tap still edits, a swipe
      // still scrolls, and a mouse moving off early still selects text.
      delay: HOLD_TO_DRAG_MS,
      // A finger held still slips a little, which should still select the row.
      fallbackTolerance: HOLD_SLOP_PX,
      touchStartThreshold: HOLD_SLOP_PX,
      chosenClass: "drag-chosen",
      forceFallback: true,
      // A nested list's ghost would otherwise be appended inside the row it is dragged out of.
      fallbackOnBody: true,
      group: DRAG_GROUP,
      filter: "[contenteditable], [role=toolbar]",
      preventOnFilter: false,
      onChoose: () => {
        platform.tapFeedback();
        heldPress = true;
      },
      onUnchoose: (event) => {
        const entryId = event.item.dataset.id;
        if (heldPress && !preview && entryId) hold(entryId);
      },
      onStart: (event) => {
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

    // A held press doesn't always end in a click, so the next press starts afresh. Captured, so it
    // runs before Sortable sees the press.
    function forgetHeldPress() {
      heldPress = false;
    }
    list.addEventListener("pointerdown", forgetHeldPress, true);
    // On the document, since React's own capturing handlers run at its root, above the list.
    document.addEventListener("click", swallowHeldClick, true);

    return () => {
      preview?.indicator.remove();
      list.removeEventListener("pointerdown", forgetHeldPress, true);
      document.removeEventListener("click", swallowHeldClick, true);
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

function EntryItem({
  node,
  previousSibling,
  depth,
  editor,
}: {
  node: EntryNode;
  previousSibling: EntryNode | undefined;
  depth: number;
  editor: EntryEditor;
}) {
  const editing = useEditingOf(editor, node.id);
  const selected = useSelectedOf(editor, node.id);
  const selecting = useIsSelecting(editor);
  const { dispatch } = editor;
  const current: Content = editing ? { ...node, ...textOf(editing) } : node;
  const caret = editing ? editing.caret : null;
  const row = {
    depth,
    treeHeight: treeHeight(node),
    hasSiblingAbove: previousSibling !== undefined,
  };
  const collapsed = canFold(row) && node.collapsed;
  const { id } = node;
  const toggleStatus = () => dispatch({ kind: "toggleStatus", id });
  const togglePinned = () => dispatch({ kind: "togglePinned", id });
  return (
    <EntryRow
      entry={node}
      text={current.text}
      treeHeight={row.treeHeight}
      caret={caret}
      selected={selected}
      selecting={selecting}
      nestRoom={MAX_NESTING_DEPTH - 1 - depth}
      dispatch={dispatch}
      glyph={
        current.kind === "task" ? (
          <TaskCheckbox status={current.status} onToggle={toggleStatus} />
        ) : (
          <NoteBullet />
        )
      }
      foldButton={
        canFold(row) ? (
          <FoldButton
            collapsed={collapsed}
            onToggle={() => dispatch({ kind: "setCollapsed", id, collapsed: !collapsed })}
          />
        ) : undefined
      }
      pinButton={node.pinned ? <PinButton onUnpin={togglePinned} /> : undefined}
      toolbar={
        caret === null ? undefined : (
          <EntryToolbar
            kind={current.kind}
            onSetKind={(entryKind) => dispatch({ kind: "setKind", id, entryKind })}
            onIndent={canNest(row) ? () => dispatch({ kind: "indent", id }) : undefined}
            onOutdent={canLift(row) ? () => dispatch({ kind: "outdent", id }) : undefined}
            menu={
              <EntryMenu
                status={current.status}
                pinned={node.pinned}
                disabled={current.text.trim() === ""}
                actions={{
                  onToggleStatus: toggleStatus,
                  onTogglePinned: canPin(row) ? togglePinned : undefined,
                  onMoveToDate: canPin(row)
                    ? () => dispatch({ kind: "askRowDate", id })
                    : undefined,
                  onCopy: () => void copyText(copiedText(current, node.children)),
                  onDelete: () => dispatch({ kind: "askRowDelete", id }),
                  onSelect: () => dispatch({ kind: "selectFrom", id, toward: 0 }),
                }}
              />
            }
          />
        )
      }
    >
      {canFold(row) && !collapsed ? (
        <EntryArea nodes={node.children} parentId={node.id} depth={depth + 1} editor={editor} />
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
}: {
  dayKey?: DayKey;
  nodes: EntryNode[];
  parentId?: EntryID | null;
  depth?: number;
  editor: EntryEditor;
}) {
  const listRef = useRef<HTMLUListElement>(null);
  const isRoot = parentId === null;

  useSortableList(
    listRef,
    (entryId, targetList, orderedIds) => {
      const target = dropTarget(targetList);
      if (target) editor.dispatch({ kind: "move", entryId, target, orderedIds });
    },
    (entryId) => editor.dispatch({ kind: "toggleSelected", id: entryId }),
  );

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
        />
      ))}
      {dayKey !== undefined && nodes.length === 0 ? (
        <NotePlaceholder
          onStart={() => editor.dispatch({ kind: "pressBlank", date: localDayFromKey(dayKey) })}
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

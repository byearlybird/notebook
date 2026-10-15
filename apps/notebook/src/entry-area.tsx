import { localDayFromKey } from "@studio/utils";
import { useEffect, useRef } from "react";
import type { ReactNode, RefObject } from "react";
import Sortable from "sortablejs";
import type { EntryActions } from "./entries/entry-actions.ts";
import { toggleStatus, withKind } from "./entries/entry-model.ts";
import type { Content, Draft, EntryNode } from "./entries/entry-model.ts";
import type { Entry, EntryID, EntryKind, EntryPeriod } from "./entries/entry-schema.ts";
import { CLICK_SLOP_PX } from "./entry-handle.tsx";
import { EntryRow } from "./entry-row.tsx";
import { rowEntryID } from "./row-entry-id.ts";

/** Root, child, grandchild -- Tab stops indenting past this many levels. */
const MAX_NESTING_DEPTH = 3;

/** Days and the week share one group, so entries drag between them. */
const ROOT_DRAG_GROUP = "entry-roots";

/**
 * The editor-owned draft and focus behavior, plus the placement actions this
 * area passes straight through -- taken from `EntryActions` rather than
 * restated, so a change to one of those signatures reaches both.
 */
export type EntryAreaActions = Pick<
  EntryActions,
  "moveEntry" | "indentEntry" | "outdentEntry" | "reorderSiblings"
> & {
  editText: (text: string) => void;
  editNow: (entry: Entry, transform: (content: Content) => Content) => void;
  commitEntry: () => void;
  startEdit: (entry: Entry) => void;
  startEditById: (id: EntryID) => void;
  startDraft: (date: Date, parentId?: EntryID | null, kind?: EntryKind) => void;
  settleDraft: () => void;
  cancelDraft: () => void;
  changeDraftText: (text: string) => void;
  setDraftKind: (kind: EntryKind, text?: string) => void;
  placeDraft: (date: Date, parentId: EntryID | null) => void;
  toggleDraftStatus: () => void;
};

type DragPreview = {
  entryId: EntryID;
  indicator: HTMLDivElement;
  originalIds: EntryID[];
  sourceList: HTMLElement;
  targetIds: EntryID[];
  targetList: HTMLElement;
};

function sameOrder(left: EntryID[], right: EntryID[]): boolean {
  return left.length === right.length && left.every((id, index) => id === right[index]);
}

/** Wires a list up once and keeps its drop behavior current. */
function useSortableList(
  listRef: RefObject<HTMLUListElement | null>,
  onDrop: (entryId: EntryID, targetList: HTMLElement, orderedIds: EntryID[]) => void,
  options: Sortable.Options = {},
) {
  const latestRef = useRef({ listRef, onDrop, options });
  useEffect(() => {
    latestRef.current.onDrop = onDrop;
  });

  useEffect(() => {
    const list = latestRef.current.listRef.current;
    if (!list) return;
    let preview: DragPreview | null = null;

    function removeIndicator() {
      preview?.indicator.remove();
    }

    const sortable = Sortable.create(list, {
      draggable: "li[data-id]",
      handle: ".drag-handle",
      forceFallback: true,
      // The handle is also a menu button, so a press has to travel a little
      // before it stops being a click.
      fallbackTolerance: CLICK_SLOP_PX,
      ...latestRef.current.options,
      onStart: (event) => {
        const entryId = rowEntryID(event.item);
        if (!entryId) return;

        const indicator = document.createElement("div");
        indicator.className =
          "pointer-events-none fixed z-50 h-0.5 rounded-full bg-accent shadow-[0_0_0_1px_var(--color-bg)]";
        document.body.append(indicator);

        const itemRect = event.item.getBoundingClientRect();
        const listRect = list.getBoundingClientRect();
        indicator.style.cssText = `left: ${listRect.left}px; top: ${itemRect.top - 1}px; width: ${listRect.width}px;`;

        const originalIds = entryIds(list);
        preview = {
          entryId,
          indicator,
          originalIds,
          sourceList: list,
          targetIds: originalIds,
          targetList: list,
        };
      },
      onMove: (event) => {
        if (!preview) return false;

        const targetIds = entryIds(event.to).filter((id) => id !== preview?.entryId);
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
      sortable.destroy();
    };
  }, []);
}

/**
 * Where a root list files what lands in it -- read off the list itself, since
 * a drop can land in one a different entry area owns.
 */
function dropTarget(list: HTMLElement): { date: Date; period: EntryPeriod } | null {
  const { dayKey, period } = list.dataset;
  if (!dayKey || (period !== "day" && period !== "week")) return null;
  return { date: localDayFromKey(dayKey), period };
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

  useSortableList(
    listRef,
    (entryId, targetList, orderedIds) => {
      if (!isRoot) {
        void actions.reorderSiblings(parentId, entryId, orderedIds);
        return;
      }

      const target = dropTarget(targetList);
      if (target) void actions.moveEntry(entryId, target.date, orderedIds, target.period);
    },
    isRoot
      ? { group: ROOT_DRAG_GROUP, filter: "li:not([data-id])" }
      : { filter: "li:not([data-id])" },
  );

  const draftHere = draft?.parentId === parentId;

  function renderNode(node: EntryNode): ReactNode {
    const isEditing = editing?.id === node.id;
    const current = isEditing ? editing : node;
    const hasDraftChild = draft?.parentId === node.id;
    const canIndent = depth < MAX_NESTING_DEPTH - 1 && nodes[0]?.id !== node.id;
    const canOutdent = parentId !== null;

    return (
      <EntryRow
        key={node.id}
        id={node.id}
        content={current}
        editing={isEditing}
        onChangeText={actions.editText}
        onCommit={actions.commitEntry}
        onEnter={() => actions.startDraft(date, node.parentId, current.kind)}
        onFocusEntry={actions.startEditById}
        onIndent={canIndent ? () => actions.indentEntry(node.id) : undefined}
        onOutdent={canOutdent ? () => actions.outdentEntry(node.id) : undefined}
        onSetKind={(kind, text) =>
          actions.editNow(node, (content) =>
            withKind(text === undefined ? content : { ...content, text }, kind),
          )
        }
        onToggleStatus={() => actions.editNow(node, toggleStatus)}
        onStartEdit={() => actions.startEdit(node)}
      >
        {node.children.length > 0 || hasDraftChild ? (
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

  return (
    <ul
      ref={listRef}
      data-day-key={dayKey}
      data-period={isRoot ? period : undefined}
      data-entry-root={isRoot ? "" : undefined}
      className={isRoot ? "min-h-8" : undefined}
    >
      {nodes.map(renderNode)}
      {draftHere && draft ? (
        <EntryRow
          editing
          content={draft.content}
          onCancel={actions.cancelDraft}
          onChangeText={actions.changeDraftText}
          onCommit={actions.settleDraft}
          onEnter={() => actions.startDraft(date, draft.parentId, draft.content.kind)}
          onFocusEntry={actions.startEditById}
          onIndent={
            nodes.length > 0 && depth < MAX_NESTING_DEPTH - 1
              ? () => actions.placeDraft(date, nodes.at(-1)?.id ?? null)
              : undefined
          }
          onOutdent={
            draft.parentId !== null ? () => actions.placeDraft(date, outdentParentId) : undefined
          }
          onSetKind={actions.setDraftKind}
          onToggleStatus={actions.toggleDraftStatus}
        />
      ) : null}
    </ul>
  );
}

import { createEmptyHistoryState, registerHistory } from "@lexical/history";
import { DotsSixVerticalIcon } from "@phosphor-icons/react";
import { save } from "@studio/app";
import { absurd } from "@studio/utils";
import type { DayKey } from "@studio/utils";
import {
  $getNodeByKey,
  $getRoot,
  COMMAND_PRIORITY_LOW,
  createEditor,
  FOCUS_COMMAND,
  HISTORIC_TAG,
  mergeRegister,
  ParagraphNode,
} from "lexical";
import type { EditorState, LexicalEditor, NodeKey } from "lexical";
import {
  use,
  useEffectEvent,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ReactNode, Ref } from "react";
import { createPortal } from "react-dom";
import { writeOutline } from "@studio/notebook-core/entries/entry-actions";
import {
  contentOfKind,
  toggleStatus,
  toggleTaskStatus,
  treeHeight,
  withKind,
} from "@studio/notebook-core/entries/entry-model";
import type { Content, EntryNode as StoredNode } from "@studio/notebook-core/entries/entry-model";
import { outlineRows } from "@studio/notebook-core/entries/entry-outline";
import type { OutlineChange } from "@studio/notebook-core/entries/entry-outline";
import type { EntryID } from "@studio/notebook-core/entries/entry-schema";
import { nextStorageTick } from "../entries/storage-tick";
import { HomeReadTick } from "../entries/use-home-entries";
import { useEntryActions, useNotebookSpace } from "../entries/use-notebook";
import { ExtractButton } from "../extract/extract-button";
import { extractInto } from "../extract/extraction";
import { $selectedEntry, registerEntryEditing } from "./entry-commands";
import { copyEntry } from "./entry-copy";
import { MAX_NESTING_DEPTH, treeAt, treeLevels, useEntryDrag } from "./entry-drag";
import { FoldBullet, NoteBullet, TaskCheckbox } from "./entry-glyph";
import type { EntryTools, ToolCommand } from "./entry-keys";
import {
  $createEntryNode,
  $entryNodes,
  $entryRow,
  $hasChildRows,
  $indentRow,
  $isEntryNode,
  $outdentRow,
  $setContent,
  EntryNode,
} from "./entry-node";
import { EntryToolbar } from "./entry-toolbar";
import { syncOutline } from "./outline-sync";
import type { OutlineSync } from "./outline-sync";
import type { EntryList, ListEditing } from "./use-list-editing";

/** Long enough that a run of typing is one step to undo. */
const UNDO_STEP_MS = 500;

/** What the page outside an editor can ask of it. */
export type EntryEditorHandle = {
  /** Opens a new row at the end, of the kind last chosen. */
  addEntryAtEnd: () => void;
};

/**
 * A row as the page around the document needs it: what its glyph and toolbar
 * show. The text itself is left out, so typing changes none of this.
 */
type ShownRow = {
  key: NodeKey;
  id: EntryID;
  date: DayKey;
  depth: number;
  kind: Content["kind"];
  status: Content["status"];
  hasText: boolean;
  /** Whether rows are nested under it, showing or folded away. */
  hasChildren: boolean;
  collapsed: boolean;
  /** Where React renders the row's grip and glyph. */
  lead: HTMLElement;
};

const SHOWN_FIELDS = [
  "key",
  "id",
  "date",
  "depth",
  "kind",
  "status",
  "hasText",
  "hasChildren",
  "collapsed",
  "lead",
] as const satisfies (keyof ShownRow)[];

function sameShown(left: ShownRow[], right: ShownRow[]): boolean {
  return (
    left.length === right.length &&
    left.every((row, index) => SHOWN_FIELDS.every((field) => row[field] === right[index]![field]))
  );
}

function readShownRows(editor: LexicalEditor, editorState: EditorState): ShownRow[] {
  return editorState.read(() =>
    $entryNodes().flatMap((node) => {
      const key = node.getKey();
      const { id, date, depth, content, collapsed } = $entryRow(node);
      const lead = editor.getElementByKey(key)?.querySelector<HTMLElement>("[data-entry-lead]");
      if (!id || !date || !lead) return [];
      const { kind, status } = content;
      const hasText = content.text.trim() !== "";
      const hasChildren = collapsed || $hasChildRows(node);
      return [{ key, id, date, depth, kind, status, hasText, hasChildren, collapsed, lead }];
    }),
  );
}

function createEntryEditor(): LexicalEditor {
  return createEditor({
    namespace: "notebook",
    // Lexical makes a paragraph wherever it needs a block, such as for text
    // typed into an empty document; here every block is an entry.
    nodes: [
      EntryNode,
      { replace: ParagraphNode, with: () => $createEntryNode(), withKlass: EntryNode },
    ],
    onError: (error) => console.error("Entry editor failed", error),
  });
}

/** Every stored entry of trees, folded ones included, by ID. */
function indexTrees(trees: StoredNode[]): Map<EntryID, StoredNode> {
  const byId = new Map<EntryID, StoredNode>();
  const add = (node: StoredNode) => {
    byId.set(node.id, node);
    node.children.forEach(add);
  };
  trees.forEach(add);
  return byId;
}

/** The row above the row at index at the same level, which indenting nests it under. */
function siblingAbove(rows: ShownRow[], index: number): ShownRow | undefined {
  const { depth } = rows[index]!;
  const above = rows.findLast((row, at) => at < index && row.depth <= depth);
  return above?.depth === depth ? above : undefined;
}

function runIfPresent(action: (() => void) | undefined): boolean {
  if (!action) return false;
  action();
  return true;
}

/** Reports whether the shortcut was carried out, so the editor keeps any press it wasn't. */
function runTool(tools: EntryTools | null, command: ToolCommand): boolean {
  if (!tools) return false;
  switch (command.kind) {
    case "setKind":
      tools.onSetKind(command.entryKind);
      return true;
    case "ignore":
      return true;
    case "indent":
      return runIfPresent(tools.onIndent);
    case "outdent":
      return runIfPresent(tools.onOutdent);
    case "setCollapsed":
      if (!tools.onSetCollapsed) return false;
      tools.onSetCollapsed(command.collapsed);
      return true;
    case "togglePinned":
      return runIfPresent(tools.onTogglePinned);
    case "moveToDate":
      return runIfPresent(tools.onMoveToDate);
    case "copy":
      // Unlike the button, no check confirms it: the paste does.
      if (!tools.onCopy) return false;
      void tools.onCopy();
      return true;
    case "delete":
      return runIfPresent(tools.onDelete);
    case "toggleStatus":
      tools.onToggleStatus(command.status);
      return true;
    case "extract":
      return runIfPresent(tools.onExtract);
    default:
      return absurd(command);
  }
}

/**
 * The entries of one day, or of Pinned, as one document: text moves between
 * rows as it does between lines of a text editor, with undo. The stored
 * entries stay the truth (`syncOutline`), so everything else that reads or
 * writes entries works as if each row were edited alone.
 *
 * What changes a row's text, kind, status, nesting or existence is an edit to
 * the document, saved a moment later. What files it elsewhere, folds or pins
 * it is written to storage at once, and the document follows.
 */
export function EntryEditor({
  ref,
  list,
  dayKey,
  label,
  nodes,
  editing,
}: {
  ref?: Ref<EntryEditorHandle>;
  list: EntryList;
  /** The day a day's rows are filed under. In Pinned, today: where a row is filed with none above it to follow. */
  dayKey: DayKey;
  /** Names the editor to a screen reader. */
  label: string;
  /** The stored trees the document shows. */
  nodes: StoredNode[];
  editing: ListEditing;
}) {
  const space = useNotebookSpace();
  const actions = useEntryActions();
  const readTick = use(HomeReadTick);
  const rootRef = useRef<HTMLDivElement>(null);
  const syncRef = useRef<OutlineSync | null>(null);
  const [editor] = useState(createEntryEditor);
  const [rows, setRows] = useState<ShownRow[]>([]);
  /** The row the caret is in, while the editor has focus. */
  const [activeKey, setActiveKey] = useState<NodeKey | null>(null);
  const storedById = useMemo(() => indexTrees(nodes), [nodes]);
  /** Levels an entry's stored tree spans, folded children included; 1 for a row not stored yet. */
  const storedHeight = (id: EntryID) => {
    const stored = storedById.get(id);
    return stored ? treeHeight(stored) : 1;
  };

  const flush = () => syncRef.current?.flush() ?? Promise.resolve();
  /** Writes to storage once the document's own edits are there, so the write reads them. */
  const afterSaving = (write: () => Promise<void>) => void flush().then(() => save(write()));
  /** Edits the row behind key, if it is still in the document. */
  const editRow = (key: NodeKey, edit: (node: EntryNode) => void) => {
    editor.update(() => {
      const node = $getNodeByKey(key);
      if ($isEntryNode(node)) edit(node);
    });
  };

  const activeIndex = rows.findIndex((row) => row.key === activeKey);
  const active = rows[activeIndex];
  let tools: EntryTools | null = null;
  let toolbar: ReactNode = null;
  if (active) {
    const { key, id, depth, hasText, hasChildren, collapsed } = active;
    const stored = storedById.get(id);
    const content: Content =
      active.kind === "task"
        ? { kind: "task", text: "", status: active.status ?? "incomplete" }
        : { kind: "note", text: "", status: null };
    // A row not stored yet is pinned if it was typed into Pinned.
    const pinned = stored?.pinned ?? (list === "pinned" && depth === 0);
    // Folded children count toward the nesting cap, and only the stored tree has them.
    const height = Math.max(treeLevels(treeAt(rows, activeIndex)), storedHeight(id));
    const readText = () =>
      editor.getEditorState().read(() => {
        const node = $getNodeByKey(key);
        return $isEntryNode(node) ? node.getTextContent() : "";
      });
    const newParent = siblingAbove(rows, activeIndex);
    // Pinned's top level mixes days and leaves out unpinned roots, so the row
    // above isn't the root indenting would nest under.
    const canIndent =
      depth + 1 + height <= MAX_NESTING_DEPTH &&
      newParent !== undefined &&
      !(list === "pinned" && depth === 0);
    // A document edit, so undo takes it back. Nesting under a folded row
    // unfolds it, which only storage can do: the document lacks its children.
    const indent = newParent?.collapsed
      ? () => afterSaving(() => actions.indentEntry(id))
      : () => editRow(key, $indentRow);
    // Any note with a level below it, so what's pulled out always has room to nest.
    const canExtract = depth < MAX_NESTING_DEPTH - 1 && active.kind === "note";

    tools = {
      onSetKind: (kind) => {
        editing.setNewKind(kind);
        editRow(key, (node) => $setContent(node, withKind($entryRow(node).content, kind)));
      },
      onIndent: canIndent ? indent : undefined,
      onOutdent: depth > 0 ? () => editRow(key, $outdentRow) : undefined,
      onSetCollapsed: hasChildren
        ? (next) => afterSaving(() => actions.setCollapsed(id, next))
        : undefined,
      // A child is filed with its root, and an empty row is deleted as the picker takes focus.
      onMoveToDate:
        depth === 0 && (hasText || hasChildren)
          ? () => void flush().then(() => editing.pickDateFor(id, active.date))
          : undefined,
      onCopy:
        hasText || hasChildren ? () => copyEntry(readText(), stored?.children ?? []) : undefined,
      onTogglePinned:
        depth === 0 ? () => afterSaving(() => actions.setPinned(id, !pinned)) : undefined,
      // There's no bringing folded children back with undo, so a row can't be deleted with its children in one tap.
      onDelete: hasChildren
        ? undefined
        : () => {
            editRow(key, (node) => node.remove());
            if (rows.length === 1) editor.blur();
          },
      onToggleStatus: (status) =>
        editRow(key, (node) =>
          $setContent(node, toggleTaskStatus($entryRow(node).content, status)),
        ),
      onExtract:
        canExtract && hasText
          ? () => {
              const text = readText();
              void flush().then(() => extractInto(id, text, actions.appendChildren));
            }
          : undefined,
    };
    toolbar = (
      <EntryToolbar
        content={content}
        collapsed={collapsed}
        pinned={pinned}
        tools={tools}
        extra={canExtract ? <ExtractButton entryId={id} onExtract={tools.onExtract} /> : undefined}
      />
    );
  }

  const runShortcut = useEffectEvent((command: ToolCommand) => runTool(tools, command));
  const write = useEffectEvent((change: OutlineChange) =>
    space.transaction(async (tx) => {
      await writeOutline(tx, change, list === "pinned");
      // Taken inside the transaction, so every read after it shows this write.
      return nextStorageTick();
    }),
  );
  const rootDate = useEffectEvent((previous: DayKey | null, own: DayKey | null) =>
    list === "day" ? dayKey : (own ?? previous ?? dayKey),
  );

  // Before the page paints, as is the offer below, so rows already read show
  // with the page rather than a moment after an empty editor.
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    editor.setRootElement(root);
    const history = createEmptyHistoryState();
    const sync = syncOutline(editor, {
      write,
      rootDate,
      // `save` reports it; the edit stays in the document.
      onWriteFailed: (error) => save(Promise.reject(error)),
      forgetUndo: () => {
        history.undoStack = [];
        history.redoStack = [];
      },
    });
    syncRef.current = sync;

    const showActive = (editorState: EditorState) => {
      // A browser keeps a selection in an editor that has lost focus.
      const focused = root.contains(document.activeElement);
      setActiveKey(focused ? editorState.read(() => $selectedEntry()?.getKey() ?? null) : null);
    };
    const showRows = (editorState: EditorState) => {
      const shown = readShownRows(editor, editorState);
      setRows((current) => (sameShown(current, shown) ? current : shown));
      showActive(editorState);
    };
    showRows(editor.getEditorState());

    const flushWhenHidden = () => {
      if (document.visibilityState === "hidden") void sync.flush();
    };
    document.addEventListener("visibilitychange", flushWhenHidden);
    const unregister = mergeRegister(
      registerEntryEditing(editor, {
        runTool: runShortcut,
        onBlur: () => {
          setActiveKey(null);
          void sync.flush();
        },
      }),
      registerHistory(editor, history, UNDO_STEP_MS),
      editor.registerCommand(
        FOCUS_COMMAND,
        () => {
          showRows(editor.getEditorState());
          return false;
        },
        COMMAND_PRIORITY_LOW,
      ),
      editor.registerUpdateListener(({ editorState, dirtyElements, dirtyLeaves, tags }) => {
        // Moving the caret changes no row. Undo and redo swap the whole document and mark none.
        const changed = dirtyElements.size > 0 || dirtyLeaves.size > 0 || tags.has(HISTORIC_TAG);
        if (changed) showRows(editorState);
        else showActive(editorState);
      }),
    );
    return () => {
      document.removeEventListener("visibilitychange", flushWhenHidden);
      sync.stop();
      syncRef.current = null;
      unregister();
      editor.setRootElement(null);
    };
  }, [editor]);

  // After the effect above, which makes the sync this offers the rows to.
  useLayoutEffect(() => {
    syncRef.current?.offer(outlineRows(nodes), readTick);
  }, [nodes, readTick]);

  useEntryDrag(rootRef, storedHeight, (entryId, target, orderedIds) =>
    afterSaving(() => actions.moveEntry(entryId, target, orderedIds)),
  );

  useImperativeHandle(ref, () => ({
    addEntryAtEnd: () => {
      editor.update(() => {
        const last = $entryNodes().at(-1);
        // A row already waiting, empty, at the end is the new row.
        const lastRow = last && $entryRow(last);
        if (last && lastRow?.content.text === "" && lastRow.depth === 0) {
          last.selectStart();
          return;
        }
        const node = $createEntryNode(contentOfKind(editing.newKind, ""), dayKey);
        $getRoot().append(node);
        node.selectStart();
      });
      rootRef.current?.focus({ preventScroll: true });
    },
  }));

  return (
    <>
      <div
        ref={rootRef}
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline
        aria-label={label}
        data-day-key={list === "day" ? dayKey : undefined}
        data-list={list}
        // Room to click into, or drop an entry on, while it has no rows.
        className="min-h-8 outline-none"
      />
      {rows.map((row) =>
        createPortal(
          <RowLead
            row={row}
            onToggleStatus={() =>
              editRow(row.key, (node) => $setContent(node, toggleStatus($entryRow(node).content)))
            }
            onToggleFold={() => afterSaving(() => actions.setCollapsed(row.id, !row.collapsed))}
          />,
          row.lead,
          row.key,
        ),
      )}
      {toolbar}
    </>
  );
}

/**
 * What leads a row: the grip a mouse drags it by, and its mark. A task's mark
 * is its checkbox, which wears a ring while folded; any other row with
 * children is a fold toggle.
 */
function RowLead({
  row,
  onToggleStatus,
  onToggleFold,
}: {
  row: ShownRow;
  onToggleStatus: () => void;
  onToggleFold: () => void;
}) {
  let glyph: ReactNode;
  if (row.kind === "task") {
    glyph = (
      <TaskCheckbox
        status={row.status ?? "incomplete"}
        collapsed={row.collapsed}
        onToggle={onToggleStatus}
      />
    );
  } else if (row.hasChildren) {
    glyph = <FoldBullet collapsed={row.collapsed} onToggle={onToggleFold} />;
  } else {
    glyph = <NoteBullet />;
  }
  return (
    <>
      {/* A mouse's shortcut past the hold to drag, sitting in the gutter so the glyph lines up with the day's heading; touch has no hover to reveal it. */}
      <span
        aria-hidden
        data-drag-handle
        className="absolute top-2 -left-2 hidden cursor-grab text-text-muted opacity-0 transition-opacity group-hover:opacity-100 motion-reduce:transition-none pointer-fine:flex"
      >
        <DotsSixVerticalIcon className="size-4" />
      </span>
      {glyph}
    </>
  );
}

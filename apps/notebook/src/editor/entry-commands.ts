import { registerRichText } from "@lexical/rich-text";
import {
  $addUpdateTag,
  $createTextNode,
  $getNodeByKey,
  $getSelection,
  $hasUpdateTag,
  $isRangeSelection,
  BLUR_COMMAND,
  COMMAND_PRIORITY_HIGH,
  DELETE_CHARACTER_COMMAND,
  FORMAT_ELEMENT_COMMAND,
  FORMAT_TEXT_COMMAND,
  HISTORY_MERGE_TAG,
  INSERT_LINE_BREAK_COMMAND,
  INSERT_PARAGRAPH_COMMAND,
  KEY_DOWN_COMMAND,
  mergeRegister,
  PASTE_COMMAND,
  PASTE_TAG,
  TextNode,
} from "lexical";
import type { LexicalEditor, LexicalNode } from "lexical";
import { isCoarsePointer } from "@studio/ui";
import { contentOfKind } from "@studio/notebook-core/entries/entry-model";
import {
  $createEntryNodeLike,
  $entryRow,
  $hasChildRows,
  $isEntryNode,
  $setContent,
  $textBeforeCaret,
} from "./entry-node";
import type { EntryNode } from "./entry-node";
import { toolCommand } from "./entry-keys";
import type { ToolCommand } from "./entry-keys";
import { pastedLines } from "./entry-paste";

/** Marks an update that brings the document in step with storage, rather than an edit. */
export const STORED_TAG = "stored";

/** Typed at the start of a note, `[] ` or `[ ] ` turns it into a task, as in markdown. */
const TASK_PREFIX = /^\[ ?\] /;

/** The row a node is, or is inside. */
function $entryOf(node: LexicalNode): EntryNode | null {
  if ($isEntryNode(node)) return node;
  const parent = node.getParent();
  return $isEntryNode(parent) ? parent : null;
}

/** The row the caret, or the start of the selection, is in. */
export function $selectedEntry(): EntryNode | null {
  const selection = $getSelection();
  return $isRangeSelection(selection) ? $entryOf(selection.anchor.getNode()) : null;
}

/** A row with nothing typed in it and nothing nested under it, which isn't kept. */
function $isLeftEmpty(node: EntryNode): boolean {
  const row = $entryRow(node);
  return row.content.text.trim() === "" && !row.collapsed && !$hasChildRows(node);
}

/**
 * Enter, before Lexical splits the row at the caret. In a blank row it does
 * nothing, so a run of Enters never leaves blank rows behind. At the start of
 * a row's text it opens a row above instead, so the entry keeps its text, and
 * with it its status, pin and children.
 */
function $enter(): boolean {
  const node = $selectedEntry();
  if (!node) return false;
  const before = $textBeforeCaret(node);
  if (before === null) return false;
  if (node.getTextContent().trim() === "") return true;
  if (before.trim() !== "") return false;
  const above = $createEntryNodeLike(node);
  node.insertBefore(above);
  above.selectStart();
  return true;
}

/**
 * Backspace at the start of a row's text, before Lexical joins the row to the
 * one above. Like a list marker, a task's checkbox goes first and only the
 * next press joins. A row with folded children stays: joining it would leave
 * them without a parent.
 */
function $backspaceAtStart(): boolean {
  const node = $selectedEntry();
  if (!node || $textBeforeCaret(node) !== "") return false;
  const row = $entryRow(node);
  if (row.content.kind === "task") {
    $setContent(node, contentOfKind("note", ""));
    return true;
  }
  return row.collapsed;
}

/** Pastes text as rows of the kind of the row it lands in: see `pastedLines`. */
function $paste(text: string): void {
  const selection = $getSelection();
  if (!$isRangeSelection(selection)) return;
  const lines = pastedLines(text);
  const [first] = lines;
  if (first === undefined) return;
  const current = $selectedEntry();
  if (lines.length === 1 || !current) {
    selection.insertText(first);
    return;
  }
  // The first row's text joins the row at the caret and the text after the
  // caret moves to the end of the last, as a paste into a text editor reads.
  selection.insertNodes(
    lines.map((line) => $createEntryNodeLike(current).append($createTextNode(line))),
  );
}

function $convertTaskPrefix(textNode: TextNode): void {
  // Only as it is typed: text that arrives from storage is the entry's own.
  if ($hasUpdateTag(STORED_TAG) || textNode.getPreviousSibling() !== null) return;
  const entry = textNode.getParent();
  if (!$isEntryNode(entry) || $entryRow(entry).content.kind !== "note") return;
  const prefix = TASK_PREFIX.exec(textNode.getTextContent());
  if (!prefix) return;
  textNode.spliceText(0, prefix[0].length, "", true);
  $setContent(entry, contentOfKind("task", ""));
}

export type EntryEditing = {
  /** Runs a toolbar action's shortcut; false when the row doesn't offer it. */
  runTool: (command: ToolCommand) => boolean;
  onBlur: () => void;
};

/**
 * Makes editor edit rows as a text editor edits lines: Lexical's own keys and
 * selection, with the notebook's rules for Enter, Backspace, paste, shortcuts
 * and rows left empty. Text has no formatting.
 */
export function registerEntryEditing(editor: LexicalEditor, editing: EntryEditing): () => void {
  let previousKey: string | null = null;

  /** A row the caret has left with nothing in it is deleted, not kept blank. */
  const dropLeftEmpty = (key: string | null) => {
    if (key === null) return;
    editor.update(() => {
      // Part of the edit that moved the caret, so undo doesn't bring the blank row back alone.
      $addUpdateTag(HISTORY_MERGE_TAG);
      const node = $getNodeByKey(key);
      if ($isEntryNode(node) && $isLeftEmpty(node)) node.remove();
    });
  };

  return mergeRegister(
    registerRichText(editor),
    editor.registerCommand(INSERT_PARAGRAPH_COMMAND, $enter, COMMAND_PRIORITY_HIGH),
    // An iPhone's keyboard turns Shift on by itself at the start of a row, for
    // the capital it expects there, so its Return asks for a line break. A
    // touch keyboard offers no other way to ask for one, so on a touch screen
    // Return always makes a row; a keyboard attached to a tablet loses Shift+Return.
    editor.registerCommand(
      INSERT_LINE_BREAK_COMMAND,
      () => isCoarsePointer() && editor.dispatchCommand(INSERT_PARAGRAPH_COMMAND, undefined),
      COMMAND_PRIORITY_HIGH,
    ),
    editor.registerCommand(
      DELETE_CHARACTER_COMMAND,
      (isBackward) => isBackward && $backspaceAtStart(),
      COMMAND_PRIORITY_HIGH,
    ),
    editor.registerCommand(FORMAT_TEXT_COMMAND, () => true, COMMAND_PRIORITY_HIGH),
    editor.registerCommand(FORMAT_ELEMENT_COMMAND, () => true, COMMAND_PRIORITY_HIGH),
    editor.registerCommand(
      KEY_DOWN_COMMAND,
      (event) => {
        if (event.key === "Escape") {
          editor.blur();
          return true;
        }
        const entry = $selectedEntry();
        if (!entry) return false;
        const selection = $getSelection();
        const hasSelection = $isRangeSelection(selection) && !selection.isCollapsed();
        const command = toolCommand(event, hasSelection, $entryRow(entry).content.kind);
        // Tab never leaves the editor, even on a row that can't nest further.
        if (!command) return false;
        if (!editing.runTool(command) && event.key !== "Tab") return false;
        event.preventDefault();
        return true;
      },
      COMMAND_PRIORITY_HIGH,
    ),
    editor.registerCommand(
      PASTE_COMMAND,
      (event) => {
        const text = "clipboardData" in event ? event.clipboardData?.getData("text/plain") : null;
        event.preventDefault();
        if (text) {
          $addUpdateTag(PASTE_TAG);
          $paste(text);
        }
        return true;
      },
      COMMAND_PRIORITY_HIGH,
    ),
    editor.registerCommand(
      BLUR_COMMAND,
      () => {
        dropLeftEmpty(previousKey);
        previousKey = null;
        editing.onBlur();
        return false;
      },
      COMMAND_PRIORITY_HIGH,
    ),
    editor.registerNodeTransform(TextNode, $convertTaskPrefix),
    editor.registerUpdateListener(({ editorState }) => {
      const key = editorState.read(() => $selectedEntry()?.getKey() ?? null);
      if (key === previousKey) return;
      const left = previousKey;
      previousKey = key;
      dropLeftEmpty(left);
    }),
  );
}

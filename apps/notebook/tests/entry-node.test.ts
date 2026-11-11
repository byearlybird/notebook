import {
  $getRoot,
  $getSelection,
  $isRangeSelection,
  createEditor,
  DELETE_CHARACTER_COMMAND,
  INSERT_PARAGRAPH_COMMAND,
  ParagraphNode,
  PASTE_COMMAND,
  RootNode,
} from "lexical";
import type { LexicalCommand, LexicalEditor } from "lexical";
import { expect, test } from "vite-plus/test";
import type { OutlineRow } from "@studio/notebook-core/entries/entry-outline";
import { dayKey, nextEntryID } from "@studio/notebook-core/testing";
import { registerEntryEditing } from "../src/editor/entry-commands";
import {
  $applyRows,
  $createEntryNode,
  $entryNodes,
  $indentRow,
  $normalizeRows,
  $outdentRow,
  $readRows,
  $selectOffset,
  EntryNode,
} from "../src/editor/entry-node";

const date = dayKey("2026-09-01");

function openEditor(): LexicalEditor {
  const editor = createEditor({
    nodes: [
      EntryNode,
      { replace: ParagraphNode, with: () => $createEntryNode(), withKlass: EntryNode },
    ],
    onError: (error) => {
      throw error;
    },
  });
  registerEntryEditing(editor, { runTool: () => false, onBlur: () => {} });
  editor.registerNodeTransform(RootNode, () =>
    $normalizeRows(
      (previous, own) => own ?? previous ?? date,
      () => true,
    ),
  );
  return editor;
}

function row(text: string, depth = 0, overrides: Partial<OutlineRow> = {}): OutlineRow {
  const content = { kind: "note", text, status: null } as const;
  return { id: nextEntryID(), depth, date, content, collapsed: false, ...overrides };
}

const read = (editor: LexicalEditor) => editor.getEditorState().read($readRows);
const lines = (rows: OutlineRow[]) => rows.map((r) => `${"  ".repeat(r.depth)}${r.content.text}`);

function load(editor: LexicalEditor, rows: OutlineRow[]) {
  editor.update(() => $applyRows(rows), { discrete: true });
}

/** Puts the caret offset characters into the row at index. */
function caretAt(editor: LexicalEditor, index: number, offset: number) {
  editor.update(() => $selectOffset($entryNodes()[index]!, offset), { discrete: true });
}

/** A paste of plain text, as far as the editor reads one. */
function pasteOf(text: string): ClipboardEvent {
  // Node has no ClipboardEvent; the editor reads only these two members.
  return { clipboardData: { getData: () => text }, preventDefault: () => {} } as never;
}

/** Runs a command and commits what it did, as a key press does. */
function press<Payload>(editor: LexicalEditor, command: LexicalCommand<Payload>, payload: Payload) {
  editor.update(() => editor.dispatchCommand(command, payload), { discrete: true });
}

test("a document loads stored rows and reads the same rows back", () => {
  const editor = openEditor();
  const rows = [
    row("one"),
    row("two\nlines", 1),
    row("task", 0, { content: { kind: "task", text: "task", status: "complete" } }),
    row("folded", 0, { collapsed: true }),
  ];
  load(editor, rows);
  expect(read(editor)).toEqual(rows);
});

test("Enter inside a row keeps its entry above the cut and makes a new one below", () => {
  const editor = openEditor();
  const [first, next] = [row("hello world"), row("next")];
  load(editor, [first!, next!]);
  caretAt(editor, 0, 5);
  press(editor, INSERT_PARAGRAPH_COMMAND, undefined);

  const rows = read(editor);
  expect(lines(rows)).toEqual(["hello", " world", "next"]);
  expect(rows[0]!.id).toBe(first!.id);
  expect(rows[1]!.id).not.toBe(first!.id);
  expect(rows[1]!.date).toBe(date);
});

test("Enter in a row with children showing opens its first child", () => {
  const editor = openEditor();
  load(editor, [row("parent"), row("child", 1)]);
  caretAt(editor, 0, 6);
  press(editor, INSERT_PARAGRAPH_COMMAND, undefined);
  expect(lines(read(editor))).toEqual(["parent", "  ", "  child"]);
});

test("Enter at the start of a row opens a row above, so the entry keeps its text", () => {
  const editor = openEditor();
  const task = row("call", 0, { content: { kind: "task", text: "call", status: "complete" } });
  load(editor, [task]);
  caretAt(editor, 0, 0);
  press(editor, INSERT_PARAGRAPH_COMMAND, undefined);

  const rows = read(editor);
  expect(rows[1]).toEqual(task);
  expect(rows[0]!.content).toEqual({ kind: "task", text: "", status: "incomplete" });
});

test("Enter in a blank row does nothing, so blank rows never pile up", () => {
  const editor = openEditor();
  const rows = [row("one"), row("  ")];
  load(editor, rows);
  caretAt(editor, 1, 1);
  press(editor, INSERT_PARAGRAPH_COMMAND, undefined);
  expect(read(editor)).toEqual(rows);
});

test("a row the caret leaves blank is deleted, unless rows are nested under it", async () => {
  const editor = openEditor();
  load(editor, [row("one"), row(""), row(""), row("child", 1)]);
  caretAt(editor, 1, 0);
  caretAt(editor, 2, 0);
  caretAt(editor, 0, 0);
  // The cleanup follows the caret in an update of its own.
  await Promise.resolve();
  expect(lines(read(editor))).toEqual(["one", "", "  child"]);
});

test("pasting several lines makes a row of each, around the caret", () => {
  const editor = openEditor();
  const [first] = [row("xy")];
  load(editor, [first!]);
  caretAt(editor, 0, 1);
  press(editor, PASTE_COMMAND, pasteOf("- a\n- b\n- c"));

  const rows = read(editor);
  expect(lines(rows)).toEqual(["xa", "b", "cy"]);
  expect(rows[0]!.id).toBe(first!.id);
});

test("Backspace at the start of a row joins it to the row above, which keeps its entry", () => {
  const editor = openEditor();
  const rows = [row("one"), row("two"), row("child", 1)];
  load(editor, rows);
  caretAt(editor, 1, 0);
  press(editor, DELETE_CHARACTER_COMMAND, true);

  const after = read(editor);
  expect(lines(after)).toEqual(["onetwo", "  child"]);
  expect(after[0]!.id).toBe(rows[0]!.id);
});

test("Backspace at the start of a task takes its checkbox before joining it", () => {
  const editor = openEditor();
  const task = row("call", 0, { content: { kind: "task", text: "call", status: "incomplete" } });
  load(editor, [row("one"), task]);
  caretAt(editor, 1, 0);
  press(editor, DELETE_CHARACTER_COMMAND, true);

  expect(read(editor)[1]).toMatchObject({ id: task.id, content: { kind: "note", text: "call" } });
});

test("a row with folded children can't be joined to the row above", () => {
  const editor = openEditor();
  const rows = [row("one"), row("folded", 0, { collapsed: true })];
  load(editor, rows);
  caretAt(editor, 1, 0);
  press(editor, DELETE_CHARACTER_COMMAND, true);
  expect(read(editor)).toEqual(rows);
});

test("a row left deeper than the row above allows is lifted to fit", () => {
  const editor = openEditor();
  const rows = [row("one"), row("child", 1), row("grandchild", 2)];
  load(editor, rows);
  editor.update(() => $entryNodes()[1]!.remove(), { discrete: true });
  expect(lines(read(editor))).toEqual(["one", "  grandchild"]);
});

test("applying stored rows moves a row without losing the caret in it", () => {
  const editor = openEditor();
  const rows = [row("one"), row("two"), row("three")];
  load(editor, rows);
  caretAt(editor, 2, 3);
  // Another device moved the last row to the top and indented the middle one.
  load(editor, [rows[2]!, rows[0]!, { ...rows[1]!, depth: 1 }]);

  expect(lines(read(editor))).toEqual(["three", "one", "  two"]);
  editor.getEditorState().read(() => {
    const selection = $getSelection();
    expect($isRangeSelection(selection)).toBe(true);
    if (!$isRangeSelection(selection)) return;
    expect(selection.anchor.getNode().getTextContent()).toBe("three");
    expect(selection.anchor.offset).toBe(3);
  });
});

test("applying a row's new text keeps the caret's offset in it", () => {
  const editor = openEditor();
  const rows = [row("one two")];
  load(editor, rows);
  caretAt(editor, 0, 3);
  load(editor, [{ ...rows[0]!, content: { ...rows[0]!.content, text: "one two three" } }]);
  editor.getEditorState().read(() => {
    const selection = $getSelection();
    expect($isRangeSelection(selection) && selection.anchor.offset).toBe(3);
    expect($getRoot().getTextContent()).toBe("one two three");
  });
});

test("typing into an empty document makes a row", () => {
  const editor = openEditor();
  editor.update(
    () => {
      $getRoot().selectEnd();
      $getSelection()?.insertText("hello");
    },
    { discrete: true },
  );
  const rows = read(editor);
  expect(lines(rows)).toEqual(["hello"]);
  expect(rows[0]!.date).toBe(date);
});

test("indenting nests a row with the rows under it, under the row above at its level", () => {
  const editor = openEditor();
  load(editor, [row("one"), row("two"), row("under two", 1), row("three")]);
  editor.update(() => $indentRow($entryNodes()[1]!), { discrete: true });
  expect(lines(read(editor))).toEqual(["one", "  two", "    under two", "three"]);
});

test("outdenting files a row, with the rows under it, after its old parent's other children", () => {
  const editor = openEditor();
  const rows = [
    row("parent"),
    row("first", 1),
    row("under first", 2),
    row("second", 1),
    row("under second", 2),
    row("next"),
  ];
  load(editor, rows);
  caretAt(editor, 1, 2);
  editor.update(() => $outdentRow($entryNodes()[1]!), { discrete: true });

  expect(lines(read(editor))).toEqual([
    "parent",
    "  second",
    "    under second",
    "first",
    "  under first",
    "next",
  ]);
  // The caret goes with the row.
  const caretRow = editor.getEditorState().read(() => {
    const selection = $getSelection();
    return $isRangeSelection(selection) ? selection.anchor.getNode().getTextContent() : null;
  });
  expect(caretRow).toBe("first");
  expect(read(editor)[3]!.id).toBe(rows[1]!.id);
});

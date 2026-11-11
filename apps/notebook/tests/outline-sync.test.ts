import { $getRoot, $getSelection, createEditor, ParagraphNode, UNDO_COMMAND } from "lexical";
import type { LexicalEditor } from "lexical";
import { createEmptyHistoryState, registerHistory } from "@lexical/history";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import type { OutlineChange, OutlineRow } from "@studio/notebook-core/entries/entry-outline";
import { dayKey, nextEntryID } from "@studio/notebook-core/testing";
import { registerEntryEditing } from "../src/editor/entry-commands";
import {
  $createEntryNode,
  $entryNodes,
  $indentRow,
  $readRows,
  EntryNode,
} from "../src/editor/entry-node";
import { syncOutline } from "../src/editor/outline-sync";

const date = dayKey("2026-09-01");

beforeEach(() => {
  vi.useFakeTimers();
  // The sync asks whether the editor has focus before it moves the caret.
  vi.stubGlobal("document", { activeElement: null });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function row(text: string, depth = 0): OutlineRow {
  const content = { kind: "note", text, status: null } as const;
  return { id: nextEntryID(), depth, date, content, collapsed: false };
}

/** An editor synced to a fake store that records each write and ticks once for it. */
function openSynced() {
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
  const history = createEmptyHistoryState();
  registerHistory(editor, history, 0);
  const writes: OutlineChange[] = [];
  let tick = 0;
  let failing = false;
  const sync = syncOutline(editor, {
    write: async (change) => {
      if (failing) throw new Error("disk full");
      writes.push(change);
      tick += 1;
      return tick;
    },
    rootDate: () => date,
    onWriteFailed: () => {},
    forgetUndo: () => {
      history.undoStack = [];
      history.redoStack = [];
    },
  });
  return {
    editor,
    sync,
    writes,
    /** A read made now: after every write so far. */
    readTick: () => (tick += 1),
    fail: (next: boolean) => (failing = next),
  };
}

const lines = (editor: LexicalEditor) =>
  editor
    .getEditorState()
    .read(() => $readRows().map((r) => `${"  ".repeat(r.depth)}${r.content.text}`));

/** Types text at the end of the row at index. */
function type(editor: LexicalEditor, index: number, text: string) {
  editor.update(
    () => {
      $entryNodes()[index]!.selectEnd();
      $getSelection()?.insertText(text);
    },
    { discrete: true },
  );
}

test("typing saves once, a moment after it stops, as only the text that changed", async () => {
  const { editor, sync, writes, readTick } = openSynced();
  const one = row("one");
  sync.offer([one, row("two")], readTick());
  expect(lines(editor)).toEqual(["one", "two"]);

  type(editor, 0, "!");
  type(editor, 0, "?");
  expect(writes).toEqual([]);
  await vi.runAllTimersAsync();

  expect(writes).toEqual([
    {
      added: [],
      removed: [],
      lists: [],
      edited: [
        {
          id: one.id,
          content: { kind: "note", text: "one!?", status: null },
          textChanged: true,
          kindChanged: false,
        },
      ],
    },
  ]);
});

test("stored rows wait while an edit is unsaved, and a read from before the save is never applied", async () => {
  const { editor, sync, readTick } = openSynced();
  const one = row("one");
  sync.offer([one], readTick());

  type(editor, 0, "!");
  const staleTick = readTick();
  // Another device's row arrives mid-edit: the document keeps the edit.
  sync.offer([one, row("theirs")], staleTick);
  expect(lines(editor)).toEqual(["one!"]);
  await sync.flush();

  // That read was made before the save, so it shows the old text: applying it would undo the edit.
  sync.offer([one, row("theirs")], staleTick);
  expect(lines(editor)).toEqual(["one!"]);

  const saved = { ...one, content: { ...one.content, text: "one!" } };
  sync.offer([saved, row("theirs")], readTick());
  expect(lines(editor)).toEqual(["one!", "theirs"]);
});

test("a row deleted and brought back by undo comes back as a new entry", async () => {
  const { editor, sync, writes, readTick } = openSynced();
  const rows = [row("one"), row("two")];
  sync.offer(rows, readTick());

  editor.update(() => $entryNodes()[1]!.remove(), { discrete: true });
  await sync.flush();
  expect(writes.at(-1)).toMatchObject({ removed: [rows[1]!.id] });

  editor.dispatchCommand(UNDO_COMMAND, undefined);
  await sync.flush();
  expect(lines(editor)).toEqual(["one", "two"]);
  const added = writes.at(-1)!.added;
  expect(added.map((r) => r.content.text)).toEqual(["two"]);
  expect(added[0]!.id).not.toBe(rows[1]!.id);
});

test("indenting saves as a move, and undo moves the row back, after storage has it", async () => {
  const { editor, sync, writes, readTick } = openSynced();
  const [parent, child] = [row("parent"), row("child")];
  sync.offer([parent!, child!], readTick());

  editor.update(() => $indentRow($entryNodes()[1]!), { discrete: true });
  await sync.flush();
  expect(writes.at(-1)!.lists).toEqual([{ parentId: parent!.id, date, ids: [child!.id] }]);
  // Storage reads back what was saved, which leaves the undo history alone.
  sync.offer([parent!, { ...child!, depth: 1 }], readTick());

  editor.dispatchCommand(UNDO_COMMAND, undefined);
  await sync.flush();
  expect(lines(editor)).toEqual(["parent", "child"]);
  expect(writes.at(-1)!.lists).toEqual([{ parentId: null, date, ids: [parent!.id, child!.id] }]);
});

test("a change from storage can't be undone away", async () => {
  const { editor, sync, writes, readTick } = openSynced();
  const one = row("one");
  sync.offer([one], readTick());
  type(editor, 0, "!");
  await sync.flush();

  const theirs = { ...one, content: { ...one.content, text: "theirs" } };
  sync.offer([theirs], readTick());
  editor.dispatchCommand(UNDO_COMMAND, undefined);
  await sync.flush();

  expect(lines(editor)).toEqual(["theirs"]);
  expect(writes).toHaveLength(1);
});

test("an edit whose save failed stays in the document and is saved with the next edit", async () => {
  const { editor, sync, writes, readTick, fail } = openSynced();
  const one = row("one");
  sync.offer([one], readTick());

  fail(true);
  type(editor, 0, "!");
  await sync.flush();
  sync.offer([one], readTick());
  expect(lines(editor)).toEqual(["one!"]);

  fail(false);
  type(editor, 0, "?");
  await sync.flush();
  expect(writes.at(-1)!.edited[0]!.content.text).toBe("one!?");
});

test("typing `[] ` at the start of a note makes it a task", async () => {
  const { editor, sync, writes, readTick } = openSynced();
  sync.offer([], readTick());
  editor.update(
    () => {
      $getRoot().selectEnd();
      $getSelection()?.insertText("[] call");
    },
    { discrete: true },
  );
  await sync.flush();
  expect(writes.at(-1)!.added.map((r) => r.content)).toEqual([
    { kind: "task", text: "call", status: "incomplete" },
  ]);
});

test("a removed row that storage kept, for its folded children, keeps its ID", async () => {
  const { editor, sync, writes, readTick } = openSynced();
  const one = row("one");
  const folded = { ...row("folded"), collapsed: true };
  sync.offer([one, folded], readTick());

  editor.update(() => $entryNodes()[1]!.remove(), { discrete: true });
  await sync.flush();
  expect(writes.at(-1)!.removed).toEqual([folded.id]);

  // Storage cleared the row's text rather than delete it with children under it.
  sync.offer([one, { ...folded, content: { ...folded.content, text: "" } }], readTick());
  type(editor, 1, "again");
  await sync.flush();
  expect(writes.at(-1)!.added).toEqual([]);
  expect(writes.at(-1)!.edited.map((edit) => edit.id)).toEqual([folded.id]);
});

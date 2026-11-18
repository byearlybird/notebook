import { expect, test } from "vite-plus/test";
import type { EntryCommand } from "../src/editor/entry-commands";
import {
  commandFor,
  selectionCommandFor,
  SHORTCUTS,
  shortcutLabel,
} from "../src/editor/entry-keys";
import type { CaretInText, CaretLine, KeyedEntry, KeyPress } from "../src/editor/entry-keys";
import { entryID } from "./testing";

function press(key: string, modifiers: Partial<KeyPress> = {}): KeyPress {
  return {
    key,
    code: "",
    shiftKey: false,
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    isComposing: false,
    keyCode: 0,
    ...modifiers,
  };
}

const SINGLE_LINE: CaretLine = { first: true, last: true };

/** A caret written into its text as `|`, on a single-line row unless line says otherwise. */
function caret(marked: string, line = SINGLE_LINE): CaretInText {
  const at = marked.indexOf("|");
  const text = marked.replace("|", "");
  return { text, start: at, end: at, measureLine: () => line };
}

const id = entryID("row");
const note: KeyedEntry = { id, kind: "note", pinned: false };
const task: KeyedEntry = { id, kind: "task", status: "incomplete", pinned: false };
const NATIVE = { kind: "native" };

/** A command the textarea gets the press back from if it changes nothing. */
const command = (entryCommand: EntryCommand) => ({
  kind: "command",
  command: entryCommand,
  swallow: false,
});
/** A command whose press is taken whatever comes of it. */
const taken = (entryCommand: EntryCommand) => ({ ...command(entryCommand), swallow: true });

test("⌥⌘ and a number sets the kind, read from the digit key since ⌥ changes what it types", () => {
  const macTask = press("™", { code: "Digit2", metaKey: true, altKey: true });
  expect(commandFor(macTask, caret("ab|c"), note)).toEqual(
    taken({ kind: "setKind", id, entryKind: "task" }),
  );
  const macNote = press("¡", { code: "Digit1", metaKey: true, altKey: true });
  expect(commandFor(macNote, caret("ab|c"), task)).toEqual(
    taken({ kind: "setKind", id, entryKind: "note" }),
  );
});

test("⌘C with nothing selected copies the entry; over a selection it copies as usual", () => {
  const copy = press("c", { code: "KeyC", metaKey: true });
  expect(commandFor(copy, caret("ab|c"), note)).toEqual({ kind: "copy" });
  expect(commandFor(copy, { ...caret("|abc"), end: 2 }, note)).toEqual(NATIVE);
});

test("⌘↵ and ⇧⌘↵ complete and cancel a task or reopen it, and do nothing to another kind", () => {
  const complete = press("Enter", { metaKey: true });
  const cancel = press("Enter", { metaKey: true, shiftKey: true });
  expect(commandFor(complete, caret("call|"), task)).toEqual(
    taken({ kind: "setStatus", id, status: "complete" }),
  );
  expect(commandFor(cancel, caret("call|"), task)).toEqual(
    taken({ kind: "setStatus", id, status: "cancelled" }),
  );
  expect(commandFor(complete, caret("call|"), { ...task, status: "complete" })).toEqual(
    taken({ kind: "setStatus", id, status: "incomplete" }),
  );
  expect(commandFor(complete, caret("ca|ll"), note)).toEqual({ kind: "ignore" });
});

test("⌘↑ folds and ⌘↓ unfolds, wherever the caret is, and ⇧⌘P pins or unpins", () => {
  const middle = caret("ab|c", { first: false, last: false });
  // Left to the textarea on a row with nothing to fold, where ⌘↑ moves the caret.
  expect(commandFor(press("ArrowUp", { metaKey: true }), middle, note)).toEqual(
    command({ kind: "setCollapsed", id, collapsed: true }),
  );
  expect(commandFor(press("ArrowDown", { metaKey: true }), middle, note)).toEqual(
    command({ kind: "setCollapsed", id, collapsed: false }),
  );
  const pin = press("p", { metaKey: true, shiftKey: true });
  expect(commandFor(pin, middle, { ...note, pinned: true })).toEqual(
    command({ kind: "setPinned", id, pinned: false }),
  );
});

test("⇧⌘⌫ deletes; ⌘⌫ is left to the textarea", () => {
  const anywhere = caret("ab|c");
  const deletePress = press("Backspace", { metaKey: true, shiftKey: true });
  expect(commandFor(deletePress, anywhere, note)).toEqual(command({ kind: "delete", id }));
  expect(commandFor(press("Backspace", { metaKey: true }), anywhere, note)).toEqual(NATIVE);
});

test("a shortcut's hint is written as the Mac's menus write it", () => {
  expect(shortcutLabel(SHORTCUTS.cancel)).toBe("⇧⌘↩");
  expect(shortcutLabel(SHORTCUTS.note)).toBe("⌥⌘1");
});

test("Backspace at the very start of a task clears its kind, and of a note joins it to the row above", () => {
  const toNote = taken({ kind: "setKind", id, entryKind: "note" });
  const join = command({ kind: "mergePrevious", id });
  expect(commandFor(press("Backspace"), caret("|call"), task)).toEqual(toNote);
  expect(commandFor(press("Backspace"), caret("|and eggs"), note)).toEqual(join);
  expect(commandFor(press("Backspace"), caret("|"), note)).toEqual(join);
  // An iPhone's keyboard holds Shift at a row's start, ready for a capital.
  const shifted = press("Backspace", { shiftKey: true });
  expect(commandFor(shifted, caret("|and eggs"), note)).toEqual(join);
  expect(commandFor(shifted, caret("|call"), task)).toEqual(toNote);
});

test("Backspace elsewhere, or over a selection, is left to the textarea", () => {
  expect(commandFor(press("Backspace"), caret("ca|ll"), task)).toEqual(NATIVE);
  const selection = { ...caret("|call"), end: 2 };
  expect(commandFor(press("Backspace"), selection, task)).toEqual(NATIVE);
});

test("Enter at the end of the text opens a new row below, and at the start one above", () => {
  const below = taken({ kind: "addBeside", id, side: "below" });
  const above = taken({ kind: "addBeside", id, side: "above" });
  expect(commandFor(press("Enter"), caret("buy milk|"), note)).toEqual(below);
  expect(commandFor(press("Enter"), caret("buy milk|  "), note)).toEqual(below);
  expect(commandFor(press("Enter"), caret("|buy milk"), note)).toEqual(above);
  expect(commandFor(press("Enter"), caret("  |buy milk"), note)).toEqual(above);
});

test("Enter in a blank row steps out of the list: a task loses its checkbox, a note is lifted out", () => {
  expect(commandFor(press("Enter"), caret("  |"), task)).toEqual(
    taken({ kind: "setKind", id, entryKind: "note" }),
  );
  // At the top level there is nothing to lift out of, and the press is still
  // taken, so blank rows never pile up.
  expect(commandFor(press("Enter"), caret("|"), note)).toEqual(taken({ kind: "outdent", id }));
});

test("Enter inside the text splits it at the caret, trimming both halves", () => {
  expect(commandFor(press("Enter"), caret("buy milk |and eggs"), note)).toEqual(
    taken({
      kind: "split",
      id,
      keepText: "buy milk",
      keepTask: null,
      rows: [{ text: "and eggs", task: null, depth: 0 }],
      caretOffset: 0,
    }),
  );
});

test("Enter over a selection splits around it, dropping the selected text", () => {
  const selection = { ...caret("buy |milk and eggs"), end: 13 };
  expect(commandFor(press("Enter"), selection, note)).toMatchObject({
    command: { kind: "split", keepText: "buy", rows: [{ text: "eggs" }] },
  });
});

test("Delete at the end of the text joins the row below; elsewhere it is left to the textarea", () => {
  expect(commandFor(press("Delete"), caret("buy milk|"), note)).toEqual(
    command({ kind: "mergeNext", id }),
  );
  expect(commandFor(press("Delete"), caret("buy| milk"), note)).toEqual(NATIVE);
});

test("← at the start and → at the end step to the next row, as across a line break", () => {
  expect(commandFor(press("ArrowLeft"), caret("|milk"), note)).toEqual(
    command({ kind: "stepOver", id, direction: -1 }),
  );
  expect(commandFor(press("ArrowRight"), caret("milk|"), note)).toEqual(
    command({ kind: "stepOver", id, direction: 1 }),
  );
  expect(commandFor(press("ArrowLeft"), caret("mi|lk"), note)).toEqual(NATIVE);
  // Over a selection the arrow only collapses it, as in any text field.
  const selection = { ...caret("|milk"), end: 4 };
  expect(commandFor(press("ArrowRight"), selection, note)).toEqual(NATIVE);
});

test("Shift and an arrow select to the end of the text first, and whole rows from there", () => {
  const up = press("ArrowUp", { shiftKey: true });
  const down = press("ArrowDown", { shiftKey: true });
  expect(commandFor(up, caret("mi|lk"), note)).toEqual(NATIVE);
  expect(commandFor(up, { ...caret("|milk"), end: 2 }, note)).toEqual(
    command({ kind: "selectFrom", id, toward: -1 }),
  );
  expect(commandFor(down, caret("mi|lk"), note)).toEqual(NATIVE);
  expect(commandFor(down, caret("milk|"), note)).toEqual(
    command({ kind: "selectFrom", id, toward: 1 }),
  );
});

test("⌘A selects the text first, and the day once the text already is", () => {
  const selectAll = press("a", { code: "KeyA", metaKey: true });
  const day = command({ kind: "selectDay" });
  expect(commandFor(selectAll, caret("mi|lk"), note)).toEqual(NATIVE);
  expect(commandFor(selectAll, { ...caret("|milk"), end: 4 }, note)).toEqual(day);
  expect(commandFor(selectAll, caret("|"), note)).toEqual(day);
});

test("with rows selected, the keys act on the rows as they would on selected text", () => {
  const selection = (entryCommand: EntryCommand) => ({ kind: "command", command: entryCommand });
  expect(selectionCommandFor(press("ArrowDown"))).toEqual(
    selection({ kind: "moveSelection", direction: 1, extend: false }),
  );
  expect(selectionCommandFor(press("ArrowUp", { shiftKey: true }))).toEqual(
    selection({ kind: "moveSelection", direction: -1, extend: true }),
  );
  expect(selectionCommandFor(press("Enter"))).toEqual(selection({ kind: "openSelected" }));
  expect(selectionCommandFor(press("Escape"))).toEqual(selection({ kind: "clearSelection" }));
  expect(selectionCommandFor(press("Backspace"))).toEqual(selection({ kind: "deleteSelected" }));
  expect(selectionCommandFor(press("c", { metaKey: true }))).toEqual({ kind: "copy" });
  expect(selectionCommandFor(press("x", { metaKey: true }))).toEqual({ kind: "cut" });
  expect(selectionCommandFor(press("a", { metaKey: true }))).toEqual(
    selection({ kind: "selectDay" }),
  );
  expect(selectionCommandFor(press("Tab"))).toEqual(
    selection({ kind: "nestSelected", direction: "in" }),
  );
  expect(selectionCommandFor(press("Tab", { shiftKey: true }))).toEqual(
    selection({ kind: "nestSelected", direction: "out" }),
  );
  // Typing with rows selected is not an edit of them, and other shortcuts are the app's.
  expect(selectionCommandFor(press("a"))).toEqual(NATIVE);
  expect(selectionCommandFor(press("k", { metaKey: true }))).toEqual(NATIVE);
});

test("Tab indents and Shift+Tab outdents, the press taken even where the row can't move", () => {
  expect(commandFor(press("Tab"), caret("ab|c"), note)).toEqual(taken({ kind: "indent", id }));
  expect(commandFor(press("Tab", { shiftKey: true }), caret("ab|c"), note)).toEqual(
    taken({ kind: "outdent", id }),
  );
});

test("Escape stops typing and leaves the row selected, even with a modifier held", () => {
  expect(commandFor(press("Escape", { shiftKey: true }), caret("ab|c"), note)).toEqual(
    taken({ kind: "selectFrom", id, toward: 0 }),
  );
});

test("a modified Enter or arrow is left to the textarea", () => {
  expect(commandFor(press("Enter", { shiftKey: true }), caret("ab|c"), note)).toEqual(NATIVE);
  expect(commandFor(press("ArrowUp", { altKey: true }), caret("ab|c"), note)).toEqual(NATIVE);
});

test("an arrow steps to the next row only from the row's first or last line", () => {
  const onFirstLine = caret("ab|c", { first: true, last: false });
  const onLastLine = caret("ab|c", { first: false, last: true });
  expect(commandFor(press("ArrowUp"), onFirstLine, note)).toEqual({ kind: "step", direction: -1 });
  expect(commandFor(press("ArrowDown"), onLastLine, note)).toEqual({ kind: "step", direction: 1 });
});

test("an arrow inside a wrapped row moves a line, as the textarea does", () => {
  const onMiddleLine = caret("ab|c", { first: false, last: false });
  expect(commandFor(press("ArrowUp"), onMiddleLine, note)).toEqual(NATIVE);
  expect(commandFor(press("ArrowDown"), onMiddleLine, note)).toEqual(NATIVE);
});

test("a key press an input method is composing with is left to it, so confirming a candidate never splits or leaves the row", () => {
  // Chrome and Firefox flag the press; Safari ends the composition first, leaving only keyCode 229.
  for (const composing of [{ isComposing: true, keyCode: 229 }, { keyCode: 229 }]) {
    expect(commandFor(press("Enter", composing), caret("買う|"), note)).toEqual(NATIVE);
    expect(commandFor(press("Enter", composing), caret("買|う"), note)).toEqual(NATIVE);
    expect(commandFor(press("Backspace", composing), caret("|ぎゅう"), note)).toEqual(NATIVE);
    expect(commandFor(press("ArrowDown", composing), caret("ぎゅう|"), note)).toEqual(NATIVE);
    expect(commandFor(press("Escape", composing), caret("ぎゅう|"), note)).toEqual(NATIVE);
  }
});

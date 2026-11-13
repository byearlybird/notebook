import { expect, test } from "vite-plus/test";
import { commandFor, SHORTCUTS, shortcutLabel } from "../src/editor/entry-keys";
import type { Caret, CaretLine, KeyPress } from "../src/editor/entry-keys";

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
function caret(marked: string, line = SINGLE_LINE): Caret {
  const at = marked.indexOf("|");
  const text = marked.replace("|", "");
  return { text, start: at, end: at, measureLine: () => line };
}

test("⌥⌘ and a number sets the kind, read from the digit key since ⌥ changes what it types", () => {
  const macTask = press("™", { code: "Digit2", metaKey: true, altKey: true });
  expect(commandFor(macTask, caret("ab|c"), "note")).toEqual({
    kind: "setKind",
    entryKind: "task",
  });
  const windowsNote = press("1", { code: "Digit1", ctrlKey: true, altKey: true });
  expect(commandFor(windowsNote, caret("ab|c"), "task")).toEqual({
    kind: "setKind",
    entryKind: "note",
  });
});

test("⌘C with nothing selected copies the entry; over a selection it copies as usual", () => {
  const copy = press("c", { code: "KeyC", metaKey: true });
  expect(commandFor(copy, caret("ab|c"), "note")).toEqual({ kind: "copy" });
  expect(commandFor(copy, { ...caret("|abc"), end: 2 }, "note")).toEqual({ kind: "native" });
});

test("⌘↵ and ⇧⌘↵ complete and cancel a task, and do nothing to another kind", () => {
  const complete = press("Enter", { metaKey: true });
  const cancel = press("Enter", { ctrlKey: true, shiftKey: true });
  expect(commandFor(complete, caret("call|"), "task")).toEqual({
    kind: "toggleStatus",
    status: "complete",
  });
  expect(commandFor(cancel, caret("call|"), "task")).toEqual({
    kind: "toggleStatus",
    status: "cancelled",
  });
  expect(commandFor(complete, caret("ca|ll"), "note")).toEqual({ kind: "ignore" });
});

test("⌘↑ folds and ⌘↓ unfolds, wherever the caret is", () => {
  const middle = caret("ab|c", { first: false, last: false });
  expect(commandFor(press("ArrowUp", { metaKey: true }), middle, "note")).toEqual({
    kind: "setCollapsed",
    collapsed: true,
  });
  expect(commandFor(press("ArrowDown", { metaKey: true }), middle, "note")).toEqual({
    kind: "setCollapsed",
    collapsed: false,
  });
});

test("⇧⌘⌫ deletes; ⌘⌫ is left to the textarea", () => {
  const anywhere = caret("ab|c");
  const deletePress = press("Backspace", { metaKey: true, shiftKey: true });
  expect(commandFor(deletePress, anywhere, "note")).toEqual({ kind: "delete" });
  const deleteToStart = press("Backspace", { metaKey: true });
  expect(commandFor(deleteToStart, anywhere, "note")).toEqual({ kind: "native" });
});

test("a shortcut's hint is written as each platform's menus write it", () => {
  expect(shortcutLabel(SHORTCUTS.cancel, true)).toBe("⇧⌘↩");
  expect(shortcutLabel(SHORTCUTS.cancel, false)).toBe("Ctrl+Shift+Enter");
  expect(shortcutLabel(SHORTCUTS.note, true)).toBe("⌥⌘1");
  expect(shortcutLabel(SHORTCUTS.note, false)).toBe("Ctrl+Alt+1");
});

test("Backspace at the very start of a task clears its kind", () => {
  expect(commandFor(press("Backspace"), caret("|call"), "task")).toEqual({ kind: "clearKind" });
});

test("Backspace at the very start of a note joins it to the row above", () => {
  expect(commandFor(press("Backspace"), caret("|and eggs"), "note")).toEqual({ kind: "mergeUp" });
  expect(commandFor(press("Backspace"), caret("|"), "note")).toEqual({ kind: "mergeUp" });
});

test("Backspace with Shift held, as an iPhone's keyboard holds it at a row's start, still joins", () => {
  expect(commandFor(press("Backspace", { shiftKey: true }), caret("|and eggs"), "note")).toEqual({
    kind: "mergeUp",
  });
  expect(commandFor(press("Backspace", { shiftKey: true }), caret("|call"), "task")).toEqual({
    kind: "clearKind",
  });
});

test("Backspace elsewhere, or over a selection, is left to the textarea", () => {
  expect(commandFor(press("Backspace"), caret("ca|ll"), "task")).toEqual({ kind: "native" });
  const selection = { ...caret("|call"), end: 2 };
  expect(commandFor(press("Backspace"), selection, "task")).toEqual({ kind: "native" });
});

test("Enter at the end of the text opens a new row below", () => {
  expect(commandFor(press("Enter"), caret("buy milk|"), "note")).toEqual({ kind: "newBelow" });
  expect(commandFor(press("Enter"), caret("buy milk|  "), "note")).toEqual({ kind: "newBelow" });
});

test("Enter in a blank row does nothing, so blank rows never pile up", () => {
  expect(commandFor(press("Enter"), caret("|"), "note")).toEqual({ kind: "ignore" });
  expect(commandFor(press("Enter"), caret("  |"), "task")).toEqual({ kind: "ignore" });
});

test("Enter at the start of the text opens a new row above", () => {
  expect(commandFor(press("Enter"), caret("|buy milk"), "note")).toEqual({ kind: "newAbove" });
  expect(commandFor(press("Enter"), caret("  |buy milk"), "note")).toEqual({ kind: "newAbove" });
});

test("Enter inside the text splits it at the caret, trimming both halves", () => {
  expect(commandFor(press("Enter"), caret("buy milk |and eggs"), "note")).toEqual({
    kind: "split",
    keepText: "buy milk",
    splitText: "and eggs",
  });
});

test("Enter over a selection splits around it, dropping the selected text", () => {
  const selection = { ...caret("buy |milk and eggs"), end: 13 };
  expect(commandFor(press("Enter"), selection, "note")).toEqual({
    kind: "split",
    keepText: "buy",
    splitText: "eggs",
  });
});

test("Tab indents and Shift+Tab outdents", () => {
  expect(commandFor(press("Tab"), caret("ab|c"), "note")).toEqual({ kind: "indent" });
  expect(commandFor(press("Tab", { shiftKey: true }), caret("ab|c"), "note")).toEqual({
    kind: "outdent",
  });
});

test("Escape leaves the row, even with a modifier held", () => {
  expect(commandFor(press("Escape", { shiftKey: true }), caret("ab|c"), "note")).toEqual({
    kind: "leave",
  });
});

test("a modified Enter or arrow is left to the textarea", () => {
  expect(commandFor(press("Enter", { shiftKey: true }), caret("ab|c"), "note")).toEqual({
    kind: "native",
  });
  expect(commandFor(press("ArrowUp", { altKey: true }), caret("ab|c"), "note")).toEqual({
    kind: "native",
  });
});

test("an arrow steps to the next row only from the row's first or last line", () => {
  const onFirstLine = caret("ab|c", { first: true, last: false });
  const onLastLine = caret("ab|c", { first: false, last: true });
  expect(commandFor(press("ArrowUp"), onFirstLine, "note")).toEqual({ kind: "focus", step: -1 });
  expect(commandFor(press("ArrowDown"), onLastLine, "note")).toEqual({ kind: "focus", step: 1 });
});

test("an arrow inside a wrapped row moves a line, as the textarea does", () => {
  const onMiddleLine = caret("ab|c", { first: false, last: false });
  expect(commandFor(press("ArrowUp"), onMiddleLine, "note")).toEqual({ kind: "native" });
  expect(commandFor(press("ArrowDown"), onMiddleLine, "note")).toEqual({ kind: "native" });
});

test("a key press an input method is composing with is left to it, so confirming a candidate never splits or leaves the row", () => {
  // Chrome and Firefox flag the press; Safari ends the composition first, leaving only keyCode 229.
  for (const composing of [{ isComposing: true, keyCode: 229 }, { keyCode: 229 }]) {
    expect(commandFor(press("Enter", composing), caret("買う|"), "note")).toEqual({
      kind: "native",
    });
    expect(commandFor(press("Enter", composing), caret("買|う"), "note")).toEqual({
      kind: "native",
    });
    expect(commandFor(press("Backspace", composing), caret("|ぎゅう"), "note")).toEqual({
      kind: "native",
    });
    expect(commandFor(press("ArrowDown", composing), caret("ぎゅう|"), "note")).toEqual({
      kind: "native",
    });
    expect(commandFor(press("Escape", composing), caret("ぎゅう|"), "note")).toEqual({
      kind: "native",
    });
  }
});

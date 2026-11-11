import { expect, test } from "vite-plus/test";
import { SHORTCUTS, shortcutLabel, toolCommand } from "../src/editor/entry-keys";
import type { KeyPress } from "../src/editor/entry-keys";

function press(key: string, modifiers: Partial<KeyPress> = {}): KeyPress {
  return {
    key,
    code: "",
    shiftKey: false,
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    ...modifiers,
  };
}

test("⌥⌘ and a number sets the kind, read from the digit key since ⌥ changes what it types", () => {
  const macTask = press("™", { code: "Digit2", metaKey: true, altKey: true });
  expect(toolCommand(macTask, false, "note")).toEqual({ kind: "setKind", entryKind: "task" });
  const windowsNote = press("1", { code: "Digit1", ctrlKey: true, altKey: true });
  expect(toolCommand(windowsNote, false, "task")).toEqual({ kind: "setKind", entryKind: "note" });
});

test("⌘C with nothing selected copies the entry; over a selection it copies as usual", () => {
  const copy = press("c", { code: "KeyC", metaKey: true });
  expect(toolCommand(copy, false, "note")).toEqual({ kind: "copy" });
  expect(toolCommand(copy, true, "note")).toBeNull();
});

test("⌘↵ and ⇧⌘↵ complete and cancel a task, and do nothing to another kind", () => {
  const complete = press("Enter", { metaKey: true });
  const cancel = press("Enter", { ctrlKey: true, shiftKey: true });
  expect(toolCommand(complete, false, "task")).toEqual({
    kind: "toggleStatus",
    status: "complete",
  });
  expect(toolCommand(cancel, false, "task")).toEqual({ kind: "toggleStatus", status: "cancelled" });
  expect(toolCommand(complete, false, "note")).toEqual({ kind: "ignore" });
});

test("⌘↑ folds and ⌘↓ unfolds", () => {
  expect(toolCommand(press("ArrowUp", { metaKey: true }), false, "note")).toEqual({
    kind: "setCollapsed",
    collapsed: true,
  });
  expect(toolCommand(press("ArrowDown", { metaKey: true }), false, "note")).toEqual({
    kind: "setCollapsed",
    collapsed: false,
  });
});

test("⇧⌘⌫ deletes and ⌘J extracts; ⌘⌫ is left to the editor", () => {
  const deletePress = press("Backspace", { metaKey: true, shiftKey: true });
  expect(toolCommand(deletePress, false, "note")).toEqual({ kind: "delete" });
  const extract = press("j", { code: "KeyJ", ctrlKey: true });
  expect(toolCommand(extract, false, "note")).toEqual({ kind: "extract" });
  expect(toolCommand(press("Backspace", { metaKey: true }), false, "note")).toBeNull();
});

test("Tab indents and Shift+Tab outdents", () => {
  expect(toolCommand(press("Tab"), false, "note")).toEqual({ kind: "indent" });
  expect(toolCommand(press("Tab", { shiftKey: true }), false, "note")).toEqual({ kind: "outdent" });
});

test("plain keys, Enter and the arrows among them, are the editor's", () => {
  for (const key of ["a", "Enter", "Backspace", "ArrowUp", "ArrowDown"]) {
    expect(toolCommand(press(key), false, "task")).toBeNull();
  }
});

test("a shortcut's hint is written as each platform's menus write it", () => {
  expect(shortcutLabel(SHORTCUTS.cancel, true)).toBe("⇧⌘↩");
  expect(shortcutLabel(SHORTCUTS.cancel, false)).toBe("Ctrl+Shift+Enter");
  expect(shortcutLabel(SHORTCUTS.note, true)).toBe("⌥⌘1");
  expect(shortcutLabel(SHORTCUTS.note, false)).toBe("Ctrl+Alt+1");
});

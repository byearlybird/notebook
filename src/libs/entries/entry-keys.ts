import type { EntryID, EntryKind } from "./entry-schema";
import type { EntryCommand } from "./entry-commands";
import { sliceText, TEXT_STYLES, trimTextEnd, trimTextStart } from "./rich-text";
import type { RichText, TextStyle } from "./rich-text";

/** A DOM keyboard event fits as is; React's, which lacks `isComposing`, does not. */
export type KeyPress = Pick<
  KeyboardEvent,
  "key" | "code" | "shiftKey" | "metaKey" | "ctrlKey" | "altKey" | "isComposing" | "keyCode"
>;

/**
 * An input method's Enter confirms a candidate and its arrows pick one, so none of them is the
 * editor's. Safari ends the composition before the keydown that confirms it, which then shows only
 * as keyCode 229 (https://bugs.webkit.org/show_bug.cgi?id=165004).
 */
function isComposing(press: KeyPress): boolean {
  return press.isComposing || press.keyCode === 229;
}

/** Visual lines, counting soft wraps. */
export type CaretLine = { first: boolean; last: boolean };

export type CaretInText = RichText & {
  start: number;
  end: number;
  measureLine: () => CaretLine;
};

/** A touch keyboard often sends no key press at all, only the edit. */
export function keyForEdit(inputType: string): "Enter" | "Backspace" | null {
  if (inputType === "insertLineBreak" || inputType === "insertParagraph") return "Enter";
  if (inputType === "deleteContentBackward") return "Backspace";
  return null;
}

/** The style the system's own text menu asked for. */
export function styleForEdit(inputType: string): TextStyle | null {
  if (inputType === "formatBold") return "bold";
  if (inputType === "formatItalic") return "italic";
  if (inputType === "formatStrikeThrough") return "strikethrough";
  return null;
}

export function styleForPress(press: KeyPress): TextStyle | null {
  return TEXT_STYLES.find((style) => matchesShortcut(press, SHORTCUTS[style])) ?? null;
}

/**
 * `native` leaves the press to the text. A `command` that changes nothing leaves it to the text
 * too, unless `swallow` keeps it from the browser, as Tab would otherwise move focus out of the row.
 */
export type KeyResult =
  | { kind: "native" }
  | { kind: "command"; command: EntryCommand; swallow: boolean }
  | { kind: "step"; direction: 1 | -1 };

export type KeyedEntry = { id: EntryID; kind: EntryKind };

/**
 * Modifiers match exactly. `mod` is ⌘ alone: the notebook is made for Apple devices, where Ctrl is
 * another key.
 */
export type Shortcut = { key: string; mod: boolean; shift: boolean; alt: boolean };

export const SHORTCUTS = {
  note: { key: "1", mod: true, shift: false, alt: true },
  task: { key: "2", mod: true, shift: false, alt: true },
  outdent: { key: "Tab", mod: false, shift: true, alt: false },
  indent: { key: "Tab", mod: false, shift: false, alt: false },
  fold: { key: "ArrowUp", mod: true, shift: false, alt: false },
  unfold: { key: "ArrowDown", mod: true, shift: false, alt: false },
  complete: { key: "Enter", mod: true, shift: false, alt: false },
  select: { key: "Escape", mod: false, shift: false, alt: false },
  // Firefox keeps ⇧⌘P for a private window and never passes it on; the button still pins there.
  pin: { key: "p", mod: true, shift: true, alt: false },
  moveToDate: { key: "m", mod: true, shift: true, alt: false },
  bold: { key: "b", mod: true, shift: false, alt: false },
  italic: { key: "i", mod: true, shift: false, alt: false },
  strikethrough: { key: "x", mod: true, shift: true, alt: false },
  copy: { key: "c", mod: true, shift: false, alt: false },
  delete: { key: "Backspace", mod: false, shift: false, alt: false },
  /** While typing, where ⌫ alone deletes text. */
  deleteOpen: { key: "Backspace", mod: true, shift: true, alt: false },
} satisfies Record<string, Shortcut>;

export type ToolName = keyof typeof SHORTCUTS;

const MOVE_UP: Shortcut = { key: "ArrowUp", mod: false, shift: false, alt: true };
const MOVE_DOWN: Shortcut = { key: "ArrowDown", mod: false, shift: false, alt: true };
const SELECT_ALL: Shortcut = { key: "a", mod: true, shift: false, alt: false };
const UNDO: Shortcut = { key: "z", mod: true, shift: false, alt: false };
const REDO: Shortcut = { key: "z", mod: true, shift: true, alt: false };

/**
 * The key a shortcut names. ⌥ turns a Mac's digits into symbols (⌥⌘1 reads as
 * "¡"), so digits are read from where they sit; letters are read as typed, so
 * ⌘J is the J on a Dvorak keyboard too.
 */
function shortcutKey(press: KeyPress): string {
  const digit = /^Digit(\d)$/.exec(press.code);
  if (digit) return digit[1]!;
  return press.key.length === 1 ? press.key.toLowerCase() : press.key;
}

export function matchesShortcut(press: KeyPress, shortcut: Shortcut): boolean {
  return (
    shortcutKey(press) === shortcut.key &&
    press.metaKey === shortcut.mod &&
    !press.ctrlKey &&
    press.shiftKey === shortcut.shift &&
    press.altKey === shortcut.alt
  );
}

const KEY_LABELS: Record<string, string> = {
  ArrowUp: "↑",
  ArrowDown: "↓",
  Enter: "↩",
  Backspace: "⌫",
  Escape: "esc",
};

export function shortcutLabel(shortcut: Shortcut): string {
  const key = shortcut.key.length === 1 ? shortcut.key.toUpperCase() : shortcut.key;
  const modifiers = [shortcut.alt ? "⌥" : "", shortcut.shift ? "⇧" : "", shortcut.mod ? "⌘" : ""];
  return modifiers.join("") + (KEY_LABELS[key] ?? key);
}

function hasNoModifierButShift(press: KeyPress): boolean {
  return !press.metaKey && !press.ctrlKey && !press.altKey;
}

function hasNoModifiers(press: KeyPress): boolean {
  return !press.shiftKey && hasNoModifierButShift(press);
}

function command(entryCommand: EntryCommand): KeyResult {
  return { kind: "command", command: entryCommand, swallow: false };
}

function swallowingCommand(entryCommand: EntryCommand): KeyResult {
  return { kind: "command", command: entryCommand, swallow: true };
}

/**
 * Rows are trimmed when they are filed, so blank space on either side of the caret counts as
 * nothing. A blank row steps out of the list instead, so a run of Enters never leaves blank rows
 * behind.
 */
function enterResult(caret: CaretInText, { id, kind }: KeyedEntry): KeyResult {
  if (!caret.text.trim()) {
    return kind === "task"
      ? swallowingCommand({ kind: "setKind", id, entryKind: "note" })
      : swallowingCommand({ kind: "outdent", id });
  }
  const before = trimTextEnd(sliceText(caret, 0, caret.start));
  const after = trimTextStart(sliceText(caret, caret.end));
  if (!after.text) return swallowingCommand({ kind: "addBeside", id, side: "below" });
  if (!before.text) return swallowingCommand({ kind: "addBeside", id, side: "above" });
  const keep = { ...before, task: null };
  const rows = [{ ...after, task: null, depth: 0 }];
  return swallowingCommand({ kind: "split", id, keep, rows, caretOffset: 0 });
}

function toolResult(press: KeyPress, id: EntryID): KeyResult | null {
  if (matchesShortcut(press, SHORTCUTS.note)) {
    return swallowingCommand({ kind: "setKind", id, entryKind: "note" });
  }
  if (matchesShortcut(press, SHORTCUTS.task)) {
    return swallowingCommand({ kind: "setKind", id, entryKind: "task" });
  }
  if (matchesShortcut(press, SHORTCUTS.outdent)) return swallowingCommand({ kind: "outdent", id });
  if (matchesShortcut(press, SHORTCUTS.indent)) return swallowingCommand({ kind: "indent", id });
  if (matchesShortcut(press, SHORTCUTS.fold)) {
    return command({ kind: "setCollapsed", id, collapsed: true });
  }
  if (matchesShortcut(press, SHORTCUTS.unfold)) {
    return command({ kind: "setCollapsed", id, collapsed: false });
  }
  if (matchesShortcut(press, SHORTCUTS.pin)) return swallowingCommand({ kind: "togglePinned", id });
  if (matchesShortcut(press, SHORTCUTS.moveToDate)) {
    return swallowingCommand({ kind: "askRowDate", id });
  }
  if (matchesShortcut(press, SHORTCUTS.deleteOpen)) {
    return swallowingCommand({ kind: "deleteRow", id });
  }
  // Taken even from a note, which has no status, so it can't reach the text as a Return.
  if (matchesShortcut(press, SHORTCUTS.complete)) {
    return swallowingCommand({ kind: "toggleStatus", id });
  }
  return null;
}

export function historyCommandFor(press: KeyPress): EntryCommand | null {
  if (matchesShortcut(press, UNDO)) return { kind: "undo" };
  if (matchesShortcut(press, REDO)) return { kind: "redo" };
  return null;
}

export function commandFor(press: KeyPress, caret: CaretInText, entry: KeyedEntry): KeyResult {
  const { id } = entry;
  if (isComposing(press)) return { kind: "native" };
  if (press.key === "Escape") return swallowingCommand({ kind: "selectFrom", id, toward: 0 });
  const historyCommand = historyCommandFor(press);
  if (historyCommand) return swallowingCommand(historyCommand);
  const toolPress = toolResult(press, id);
  if (toolPress) return toolPress;
  if (matchesShortcut(press, MOVE_UP)) {
    return swallowingCommand({ kind: "reorder", id, direction: -1 });
  }
  if (matchesShortcut(press, MOVE_DOWN)) {
    return swallowingCommand({ kind: "reorder", id, direction: 1 });
  }
  // Shift means nothing to a delete, and an iPhone's keyboard holds it at the
  // start of a row, ready for the capital it expects there.
  if (press.key === "Backspace" && hasNoModifierButShift(press)) {
    if (caret.start !== 0 || caret.end !== 0) return { kind: "native" };
    return entry.kind === "note"
      ? command({ kind: "mergePrevious", id })
      : swallowingCommand({ kind: "setKind", id, entryKind: "note" });
  }
  const collapsed = caret.start === caret.end;
  if (press.shiftKey && hasNoModifierButShift(press)) {
    if (press.key === "ArrowUp" && caret.start === 0) {
      return command({ kind: "selectFrom", id, toward: -1 });
    }
    if (press.key === "ArrowDown" && caret.end === caret.text.length) {
      return command({ kind: "selectFrom", id, toward: 1 });
    }
  }
  if (matchesShortcut(press, SELECT_ALL) && caret.start === 0 && caret.end === caret.text.length) {
    return command({ kind: "selectDay" });
  }
  if (!hasNoModifiers(press)) return { kind: "native" };

  switch (press.key) {
    case "Enter":
      return enterResult(caret, entry);
    case "Delete":
      return collapsed && caret.start === caret.text.length
        ? command({ kind: "mergeNext", id })
        : { kind: "native" };
    case "ArrowLeft":
      return collapsed && caret.start === 0
        ? command({ kind: "stepOver", id, direction: -1 })
        : { kind: "native" };
    case "ArrowRight":
      return collapsed && caret.start === caret.text.length
        ? command({ kind: "stepOver", id, direction: 1 })
        : { kind: "native" };
    case "ArrowUp":
      return caret.measureLine().first ? { kind: "step", direction: -1 } : { kind: "native" };
    case "ArrowDown":
      return caret.measureLine().last ? { kind: "step", direction: 1 } : { kind: "native" };
    default:
      return { kind: "native" };
  }
}

export type SelectionKeyResult =
  | { kind: "native" }
  | { kind: "command"; command: EntryCommand }
  | { kind: "copy" }
  | { kind: "cut" };

const CUT: Shortcut = { key: "x", mod: true, shift: false, alt: false };

export function selectionCommandFor(press: KeyPress): SelectionKeyResult {
  const selection = (entryCommand: EntryCommand): SelectionKeyResult => ({
    kind: "command",
    command: entryCommand,
  });
  if (isComposing(press)) return { kind: "native" };
  if (matchesShortcut(press, SHORTCUTS.copy)) return { kind: "copy" };
  if (matchesShortcut(press, CUT)) return { kind: "cut" };
  if (matchesShortcut(press, SHORTCUTS.moveToDate)) return selection({ kind: "askDate" });
  if (matchesShortcut(press, SHORTCUTS.pin)) return selection({ kind: "pinSelected" });
  if (matchesShortcut(press, SHORTCUTS.complete)) return selection({ kind: "tickSelected" });
  if (matchesShortcut(press, SELECT_ALL)) return selection({ kind: "selectDay" });
  if (matchesShortcut(press, SHORTCUTS.indent)) {
    return selection({ kind: "nestSelected", direction: "in" });
  }
  if (matchesShortcut(press, SHORTCUTS.outdent)) {
    return selection({ kind: "nestSelected", direction: "out" });
  }
  if (!hasNoModifierButShift(press)) return { kind: "native" };
  if (press.key === "ArrowUp" || press.key === "ArrowDown") {
    const direction = press.key === "ArrowUp" ? -1 : 1;
    return selection({ kind: "moveSelection", direction, extend: press.shiftKey });
  }
  if (press.shiftKey) return { kind: "native" };

  switch (press.key) {
    case "Enter":
      return selection({ kind: "openSelected" });
    case "Escape":
      return selection({ kind: "clearSelection" });
    case "Backspace":
    case "Delete":
      return selection({ kind: "deleteSelected" });
    default:
      return { kind: "native" };
  }
}

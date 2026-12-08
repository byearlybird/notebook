import { toggledStatus } from "../entries/entry-model";
import type { EntryID, TaskStatus } from "../entries/entry-schema";
import type { EntryCommand } from "./entry-commands";

/** The parts of a key press the editor reads; a DOM keyboard event fits as is, as React's, which lacks `isComposing`, does not. */
export type KeyPress = Pick<
  KeyboardEvent,
  "key" | "code" | "shiftKey" | "metaKey" | "ctrlKey" | "altKey" | "isComposing" | "keyCode"
>;

/**
 * Whether an input method, as Japanese, Chinese and Korean are typed with, is
 * composing text with the press: its Enter confirms a candidate and its arrows
 * pick one, so none of them is the editor's. Safari ends the composition
 * before the keydown that confirms it, which then shows only as keyCode 229
 * (https://bugs.webkit.org/show_bug.cgi?id=165004).
 */
function isComposing(press: KeyPress): boolean {
  return press.isComposing || press.keyCode === 229;
}

/** Whether the caret is on its row's first and last visual line, counting soft wraps. */
export type CaretLine = { first: boolean; last: boolean };

export type CaretInText = {
  text: string;
  start: number;
  end: number;
  /** Lays the text out to find the line, so it is called only for the keys that need it. */
  measureLine: () => CaretLine;
};

/**
 * The key behind an edit the textarea is about to make, for the edits a
 * shortcut acts on. A touch keyboard often sends no key press at all, only
 * the edit, so this is how its Return and delete reach the same rules.
 */
export function keyForEdit(inputType: string): "Enter" | "Backspace" | null {
  if (inputType === "insertLineBreak" || inputType === "insertParagraph") return "Enter";
  if (inputType === "deleteContentBackward") return "Backspace";
  return null;
}

/**
 * What a key press asks for. `native` leaves the press to the textarea and
 * `ignore` takes it and does nothing. A `command` is the editor's; if it
 * changes nothing the press is the textarea's again, unless `swallow` keeps it
 * from the browser, as Tab would otherwise move focus out of the row. The rest
 * need something of the page first: a `step` the caret's place across the
 * screen, and `copy` and `moveToDate` the clipboard and the date picker.
 */
export type KeyResult =
  | { kind: "native" }
  | { kind: "ignore" }
  | { kind: "command"; command: EntryCommand; swallow: boolean }
  | { kind: "step"; direction: 1 | -1 }
  | { kind: "copy" }
  | { kind: "moveToDate" };

/** The parts of the edited entry its keys read. */
export type KeyedEntry = { id: EntryID; pinned: boolean } & (
  | { kind: "note" }
  | { kind: "task"; status: TaskStatus }
);

/**
 * A key and the modifiers held with it, exactly: a shortcut with Shift doesn't
 * fire without it, nor one without Shift with it. `mod` is ⌘: the notebook is
 * made for Apple devices, where Ctrl is another key and never part of a shortcut.
 */
export type Shortcut = { key: string; mod: boolean; shift: boolean; alt: boolean };

/** The toolbar's actions as keys. The toolbar shows these as hints, so they can't drift apart. */
export const SHORTCUTS = {
  // ⌘⌥ and a number changes a block's type in Google Docs and Notion.
  note: { key: "1", mod: true, shift: false, alt: true },
  task: { key: "2", mod: true, shift: false, alt: true },
  outdent: { key: "Tab", mod: false, shift: true, alt: false },
  indent: { key: "Tab", mod: false, shift: false, alt: false },
  // Workflowy's and Logseq's. They take ⌘↑ and ⌘↓ from the textarea, where ⌥↑ and ⌥↓ still reach the ends.
  fold: { key: "ArrowUp", mod: true, shift: false, alt: false },
  unfold: { key: "ArrowDown", mod: true, shift: false, alt: false },
  // Firefox keeps ⇧⌘P for a private window and never passes it on; the button still pins there.
  pin: { key: "p", mod: true, shift: true, alt: false },
  // Things' Move.
  moveToDate: { key: "m", mod: true, shift: true, alt: false },
  // Only with nothing selected, as VS Code copies the line; a selection copies as usual.
  copy: { key: "c", mod: true, shift: false, alt: false },
  delete: { key: "Backspace", mod: true, shift: true, alt: false },
  // Notion and Logseq tick a to-do with ⌘⏎.
  complete: { key: "Enter", mod: true, shift: false, alt: false },
  cancel: { key: "Enter", mod: true, shift: true, alt: false },
} satisfies Record<string, Shortcut>;

export type ToolName = keyof typeof SHORTCUTS;

/** The system's Select All, which the toolbar has no button for. */
const SELECT_ALL: Shortcut = { key: "a", mod: true, shift: false, alt: false };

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

/** Whether a key press is the shortcut: its key, with exactly its modifiers. */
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
};

/** A shortcut as the Mac's menus write it, such as ⌥⇧⌘↩, as the notebook is made for Apple devices. */
export function shortcutLabel(shortcut: Shortcut): string {
  const key = shortcut.key.length === 1 ? shortcut.key.toUpperCase() : shortcut.key;
  const modifiers = [shortcut.alt ? "⌥" : "", shortcut.shift ? "⇧" : "", shortcut.mod ? "⌘" : ""];
  return modifiers.join("") + (KEY_LABELS[key] ?? key);
}

/** Enter, Backspace and the arrows act only on the bare key; `allowShift` lets Shift through. */
function isPlainKey(press: KeyPress, allowShift = false): boolean {
  return (allowShift || !press.shiftKey) && !press.metaKey && !press.ctrlKey && !press.altKey;
}

function command(entryCommand: EntryCommand, swallow = false): KeyResult {
  return { kind: "command", command: entryCommand, swallow };
}

/**
 * Enter splits the text at the caret, as in a text editor. Rows are trimmed
 * when they are filed, so blank space on either side of the caret counts as
 * nothing: with no text after it, Enter opens a new row below, and with none
 * before it, a new row above. In a blank row it steps out of the list, as in
 * any list editor: a task loses its checkbox, then a nested row is lifted out.
 * At the top level that lifts nothing, so a run of Enters never leaves blank
 * rows behind.
 */
function enterResult({ text, start, end }: CaretInText, { id, kind }: KeyedEntry): KeyResult {
  if (!text.trim()) {
    return kind === "task"
      ? command({ kind: "setKind", id, entryKind: "note" }, true)
      : command({ kind: "outdent", id }, true);
  }
  const keepText = text.slice(0, start).trimEnd();
  const splitText = text.slice(end).trimStart();
  if (!splitText) return command({ kind: "addBeside", id, side: "below" }, true);
  if (!keepText) return command({ kind: "addBeside", id, side: "above" }, true);
  const rows = [{ text: splitText, task: null, depth: 0 }];
  return command({ kind: "split", id, keepText, keepTask: null, rows, caretOffset: 0 }, true);
}

/** A toolbar action's shortcut, or null when the press is none of them. */
function toolResult(press: KeyPress, caret: CaretInText, entry: KeyedEntry): KeyResult | null {
  const { id } = entry;
  if (matchesShortcut(press, SHORTCUTS.note)) {
    return command({ kind: "setKind", id, entryKind: "note" }, true);
  }
  if (matchesShortcut(press, SHORTCUTS.task)) {
    return command({ kind: "setKind", id, entryKind: "task" }, true);
  }
  if (matchesShortcut(press, SHORTCUTS.outdent)) return command({ kind: "outdent", id }, true);
  if (matchesShortcut(press, SHORTCUTS.indent)) return command({ kind: "indent", id }, true);
  if (matchesShortcut(press, SHORTCUTS.fold)) {
    return command({ kind: "setCollapsed", id, collapsed: true });
  }
  if (matchesShortcut(press, SHORTCUTS.unfold)) {
    return command({ kind: "setCollapsed", id, collapsed: false });
  }
  if (matchesShortcut(press, SHORTCUTS.pin)) {
    return command({ kind: "setPinned", id, pinned: !entry.pinned });
  }
  if (matchesShortcut(press, SHORTCUTS.moveToDate)) return { kind: "moveToDate" };
  if (matchesShortcut(press, SHORTCUTS.copy)) {
    return caret.start === caret.end ? { kind: "copy" } : { kind: "native" };
  }
  if (matchesShortcut(press, SHORTCUTS.delete)) return command({ kind: "delete", id });
  if (matchesShortcut(press, SHORTCUTS.complete)) return statusResult(entry, "complete");
  if (matchesShortcut(press, SHORTCUTS.cancel)) return statusResult(entry, "cancelled");
  return null;
}

/** Only a task has a status, but the press is still taken, so it can't reach the textarea as a Return. */
function statusResult(entry: KeyedEntry, status: TaskStatus): KeyResult {
  if (entry.kind !== "task") return { kind: "ignore" };
  const { id } = entry;
  return command({ kind: "setStatus", id, status: toggledStatus(entry.status, status) }, true);
}

export function commandFor(press: KeyPress, caret: CaretInText, entry: KeyedEntry): KeyResult {
  const { id } = entry;
  if (isComposing(press)) return { kind: "native" };
  // Escape stops typing and leaves the row selected, so the arrows still have a place to move from.
  if (press.key === "Escape") return command({ kind: "selectFrom", id, toward: 0 }, true);
  const toolPress = toolResult(press, caret, entry);
  if (toolPress) return toolPress;
  // Shift means nothing to a delete, and an iPhone's keyboard holds it at the
  // start of a row, ready for the capital it expects there.
  if (press.key === "Backspace" && isPlainKey(press, true)) {
    if (caret.start !== 0 || caret.end !== 0) return { kind: "native" };
    // Like a list marker: backspacing into it removes the checkbox first, and
    // only then joins the row to the one above.
    return entry.kind === "note"
      ? command({ kind: "mergePrevious", id })
      : command({ kind: "setKind", id, entryKind: "note" }, true);
  }
  const collapsed = caret.start === caret.end;
  // Selecting past the text's own ends carries on by whole rows. The first
  // press reaches the end of the text, as in any text field; the next leaves it.
  if (press.shiftKey && isPlainKey(press, true)) {
    if (press.key === "ArrowUp" && caret.start === 0) {
      return command({ kind: "selectFrom", id, toward: -1 });
    }
    if (press.key === "ArrowDown" && caret.end === caret.text.length) {
      return command({ kind: "selectFrom", id, toward: 1 });
    }
  }
  // Select All selects the text first, and the day once the text already is.
  if (matchesShortcut(press, SELECT_ALL) && caret.start === 0 && caret.end === caret.text.length) {
    return command({ kind: "selectDay" });
  }
  if (!isPlainKey(press)) return { kind: "native" };

  switch (press.key) {
    case "Enter":
      return enterResult(caret, entry);
    // Delete at the end of the text joins the row below, as Backspace at the start joins the row above.
    case "Delete":
      return collapsed && caret.start === caret.text.length
        ? command({ kind: "mergeNext", id })
        : { kind: "native" };
    // The rows read as one text, so the caret steps from the end of one to the start of the next.
    case "ArrowLeft":
      return collapsed && caret.start === 0
        ? command({ kind: "stepOver", id, direction: -1 })
        : { kind: "native" };
    case "ArrowRight":
      return collapsed && caret.start === caret.text.length
        ? command({ kind: "stepOver", id, direction: 1 })
        : { kind: "native" };
    // Inside a row that wraps, an arrow moves a line as in any text field; only
    // from its first or last line does it step to the next row.
    case "ArrowUp":
      return caret.measureLine().first ? { kind: "step", direction: -1 } : { kind: "native" };
    case "ArrowDown":
      return caret.measureLine().last ? { kind: "step", direction: 1 } : { kind: "native" };
    default:
      return { kind: "native" };
  }
}

/** What a key press asks of the rows selected whole; `native` leaves the press to the page. */
export type SelectionKeyResult =
  | { kind: "native" }
  | { kind: "command"; command: EntryCommand }
  | { kind: "copy" }
  | { kind: "cut" };

const CUT: Shortcut = { key: "x", mod: true, shift: false, alt: false };

/**
 * The keys of rows selected whole, which act on the rows as the same keys act
 * on selected text: the arrows move and extend, Backspace deletes, and copy and
 * cut take the rows. Enter goes back to typing.
 */
export function selectionCommandFor(press: KeyPress): SelectionKeyResult {
  const selection = (entryCommand: EntryCommand): SelectionKeyResult => ({
    kind: "command",
    command: entryCommand,
  });
  if (isComposing(press)) return { kind: "native" };
  if (matchesShortcut(press, SHORTCUTS.copy)) return { kind: "copy" };
  if (matchesShortcut(press, CUT)) return { kind: "cut" };
  if (matchesShortcut(press, SELECT_ALL)) return selection({ kind: "selectDay" });
  if (matchesShortcut(press, SHORTCUTS.indent)) {
    return selection({ kind: "nestSelected", direction: "in" });
  }
  if (matchesShortcut(press, SHORTCUTS.outdent)) {
    return selection({ kind: "nestSelected", direction: "out" });
  }
  if (!isPlainKey(press, true)) return { kind: "native" };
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

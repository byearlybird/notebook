import type { EntryKind, TaskStatus } from "../entries/entry-schema";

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

export type Caret = {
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

/** What a key press asks of the row; `native` leaves the press to the textarea. */
export type EditorCommand =
  | { kind: "native" }
  | { kind: "setKind"; entryKind: EntryKind }
  | { kind: "clearKind" }
  | { kind: "mergeUp" }
  | { kind: "ignore" }
  | { kind: "newBelow" }
  | { kind: "newAbove" }
  | { kind: "split"; keepText: string; splitText: string }
  | { kind: "focus"; step: 1 | -1 }
  | { kind: "indent" }
  | { kind: "outdent" }
  | { kind: "setCollapsed"; collapsed: boolean }
  | { kind: "togglePinned" }
  | { kind: "moveToDate" }
  | { kind: "copy" }
  | { kind: "delete" }
  | { kind: "toggleStatus"; status: TaskStatus }
  | { kind: "leave" };

/**
 * What the toolbar's buttons and the row's shortcuts for them do. An action is
 * absent where the row doesn't offer it, which disables its button and leaves
 * its keys to the textarea.
 */
export type EntryTools = {
  /** `text` replaces the row's text in the same edit, for a conversion typed as a prefix. */
  onSetKind: (kind: EntryKind, text?: string) => void;
  onIndent?: () => void;
  onOutdent?: () => void;
  /** Absent on a row with no children to fold. */
  onSetCollapsed?: (collapsed: boolean) => void;
  /** Absent on a nested row, since only a top-level entry is pinned. */
  onTogglePinned?: () => void;
  /** Opens the date picker. Absent on a nested row, which is filed with its root. */
  onMoveToDate?: () => void;
  /**
   * Builds the text when pressed, since a row's tree can be large. Resolves to
   * whether it reached the clipboard. Absent when there's nothing to copy.
   */
  onCopy?: () => Promise<boolean>;
  onDelete?: () => void;
  onToggleStatus: (status: TaskStatus) => void;
};

/**
 * A key and the modifiers held with it, exactly: a shortcut with Shift doesn't
 * fire without it, nor one without Shift with it. `mod` is ⌘ on a Mac and Ctrl
 * elsewhere; either is taken, so the platform needn't be known to match it.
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
    (press.metaKey || press.ctrlKey) === shortcut.mod &&
    press.shiftKey === shortcut.shift &&
    press.altKey === shortcut.alt
  );
}

const OTHER_KEY_LABELS: Record<string, string> = { ArrowUp: "↑", ArrowDown: "↓" };
const MAC_KEY_LABELS: Record<string, string> = { ...OTHER_KEY_LABELS, Enter: "↩", Backspace: "⌫" };

/** A shortcut as the platform's menus write it: ⌥⇧⌘ and glyphs on a Mac, Ctrl+Alt+Shift+ elsewhere. */
export function shortcutLabel(shortcut: Shortcut, isMac: boolean): string {
  const key = shortcut.key.length === 1 ? shortcut.key.toUpperCase() : shortcut.key;
  if (isMac) {
    const modifiers = [shortcut.alt ? "⌥" : "", shortcut.shift ? "⇧" : "", shortcut.mod ? "⌘" : ""];
    return modifiers.join("") + (MAC_KEY_LABELS[key] ?? key);
  }
  const parts = [
    shortcut.mod ? "Ctrl" : null,
    shortcut.alt ? "Alt" : null,
    shortcut.shift ? "Shift" : null,
    OTHER_KEY_LABELS[key] ?? key,
  ];
  return parts.filter((part) => part !== null).join("+");
}

/** Enter, Backspace and the arrows act only on the bare key; `allowShift` lets Shift through. */
function isPlainKey(press: KeyPress, allowShift = false): boolean {
  return (allowShift || !press.shiftKey) && !press.metaKey && !press.ctrlKey && !press.altKey;
}

/**
 * Enter splits the text at the caret, as in a text editor. Rows are trimmed
 * when they are filed, so blank space on either side of the caret counts as
 * nothing: with no text after it, Enter opens a new row below, and with none
 * before it, a new row above. In a blank row it does nothing, so a run of
 * Enters never leaves blank rows behind.
 */
function enterCommand({ text, start, end }: Caret): EditorCommand {
  if (!text.trim()) return { kind: "ignore" };
  const keepText = text.slice(0, start).trimEnd();
  const splitText = text.slice(end).trimStart();
  if (!splitText) return { kind: "newBelow" };
  if (!keepText) return { kind: "newAbove" };
  return { kind: "split", keepText, splitText };
}

/** A toolbar action's shortcut, or null when the press is none of them. */
function toolCommand(press: KeyPress, caret: Caret, kind: EntryKind): EditorCommand | null {
  if (matchesShortcut(press, SHORTCUTS.note)) return { kind: "setKind", entryKind: "note" };
  if (matchesShortcut(press, SHORTCUTS.task)) return { kind: "setKind", entryKind: "task" };
  if (matchesShortcut(press, SHORTCUTS.outdent)) return { kind: "outdent" };
  if (matchesShortcut(press, SHORTCUTS.indent)) return { kind: "indent" };
  if (matchesShortcut(press, SHORTCUTS.fold)) return { kind: "setCollapsed", collapsed: true };
  if (matchesShortcut(press, SHORTCUTS.unfold)) return { kind: "setCollapsed", collapsed: false };
  if (matchesShortcut(press, SHORTCUTS.pin)) return { kind: "togglePinned" };
  if (matchesShortcut(press, SHORTCUTS.moveToDate)) return { kind: "moveToDate" };
  if (matchesShortcut(press, SHORTCUTS.copy)) {
    return caret.start === caret.end ? { kind: "copy" } : { kind: "native" };
  }
  if (matchesShortcut(press, SHORTCUTS.delete)) return { kind: "delete" };
  // Only a task has a status, but the press is still taken, so it can't reach the textarea as a Return.
  if (matchesShortcut(press, SHORTCUTS.complete)) {
    return kind === "task" ? { kind: "toggleStatus", status: "complete" } : { kind: "ignore" };
  }
  if (matchesShortcut(press, SHORTCUTS.cancel)) {
    return kind === "task" ? { kind: "toggleStatus", status: "cancelled" } : { kind: "ignore" };
  }
  return null;
}

export function commandFor(press: KeyPress, caret: Caret, kind: EntryKind): EditorCommand {
  if (isComposing(press)) return { kind: "native" };
  if (press.key === "Escape") return { kind: "leave" };
  const toolPress = toolCommand(press, caret, kind);
  if (toolPress) return toolPress;
  // Shift means nothing to a delete, and an iPhone's keyboard holds it at the
  // start of a row, ready for the capital it expects there.
  if (press.key === "Backspace" && isPlainKey(press, true)) {
    if (caret.start !== 0 || caret.end !== 0) return { kind: "native" };
    // Like a list marker: backspacing into it removes the checkbox first, and
    // only then joins the row to the one above.
    return kind === "note" ? { kind: "mergeUp" } : { kind: "clearKind" };
  }
  if (!isPlainKey(press)) return { kind: "native" };

  switch (press.key) {
    case "Enter":
      return enterCommand(caret);
    // Inside a row that wraps, an arrow moves a line as in any text field; only
    // from its first or last line does it step to the next row.
    case "ArrowUp":
      return caret.measureLine().first ? { kind: "focus", step: -1 } : { kind: "native" };
    case "ArrowDown":
      return caret.measureLine().last ? { kind: "focus", step: 1 } : { kind: "native" };
    default:
      return { kind: "native" };
  }
}

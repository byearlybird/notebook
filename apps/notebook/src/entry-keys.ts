import type { EntryKind } from "./entries/entry-schema.ts";

/** The parts of a key press the editor reads; a DOM or React keyboard event fits as is. */
export type KeyPress = Pick<KeyboardEvent, "key" | "shiftKey" | "metaKey" | "ctrlKey" | "altKey">;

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
  | { kind: "toggleKind" }
  | { kind: "clearKind" }
  | { kind: "mergeUp" }
  | { kind: "ignore" }
  | { kind: "newBelow" }
  | { kind: "newAbove" }
  | { kind: "split"; keepText: string; splitText: string }
  | { kind: "focus"; step: 1 | -1 }
  | { kind: "indent" }
  | { kind: "outdent" }
  | { kind: "leave" };

/**
 * A shortcut fires only on the bare key. Shift is the exception for Tab, where
 * it selects the opposite direction rather than disqualifying the press.
 */
function isPlainKey(press: KeyPress, allowShift = false): boolean {
  return (allowShift || !press.shiftKey) && !press.metaKey && !press.ctrlKey && !press.altKey;
}

/** ⌘⇧L, or Ctrl+Shift+L off the Mac -- the checklist shortcut from Apple Notes. */
function isToggleKindKey(press: KeyPress): boolean {
  return (
    press.key.toLowerCase() === "l" &&
    press.shiftKey &&
    (press.metaKey || press.ctrlKey) &&
    !press.altKey
  );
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

export function commandFor(press: KeyPress, caret: Caret, kind: EntryKind): EditorCommand {
  if (isToggleKindKey(press)) return { kind: "toggleKind" };
  if (press.key === "Escape") return { kind: "leave" };
  if (press.key === "Tab" && isPlainKey(press, true)) {
    return { kind: press.shiftKey ? "outdent" : "indent" };
  }
  // Shift means nothing to a delete, and an iPhone's keyboard holds it at the
  // start of a row, ready for the capital it expects there.
  if (press.key === "Backspace" && isPlainKey(press, true)) {
    if (caret.start !== 0 || caret.end !== 0) return { kind: "native" };
    // Like a list marker: backspacing into it removes the checkbox or half
    // circle first, and only then joins the row to the one above.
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

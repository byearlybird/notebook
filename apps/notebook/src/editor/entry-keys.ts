import type { EntryKind, TaskStatus } from "@studio/notebook-core/entries/entry-schema";

/** The parts of a key press the editor reads; a DOM or React keyboard event fits as is. */
export type KeyPress = Pick<
  KeyboardEvent,
  "key" | "code" | "shiftKey" | "metaKey" | "ctrlKey" | "altKey"
>;

/** What a shortcut asks of the row the caret is in. */
export type ToolCommand =
  | { kind: "setKind"; entryKind: EntryKind }
  | { kind: "ignore" }
  | { kind: "indent" }
  | { kind: "outdent" }
  | { kind: "setCollapsed"; collapsed: boolean }
  | { kind: "togglePinned" }
  | { kind: "moveToDate" }
  | { kind: "copy" }
  | { kind: "delete" }
  | { kind: "toggleStatus"; status: TaskStatus }
  | { kind: "extract" };

/**
 * What the toolbar's buttons and the row's shortcuts for them do. An action is
 * absent where the row doesn't offer it, which disables its button and leaves
 * its keys to the editor.
 */
export type EntryTools = {
  onSetKind: (kind: EntryKind) => void;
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
  /** Absent on a row that can't be extracted from, or has no text to send. */
  onExtract?: () => void;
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
  // Workflowy's and Logseq's. They take ⌘↑ and ⌘↓ from the text, where ⌥↑ and ⌥↓ still reach a row's ends.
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
  // Notion's AI.
  extract: { key: "j", mod: true, shift: false, alt: false },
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

/**
 * The toolbar action a key press is the shortcut for, or null when it is none
 * of them and the press is the editor's. `hasSelection` is whether text is
 * selected: ⌘C then copies it as usual.
 */
export function toolCommand(
  press: KeyPress,
  hasSelection: boolean,
  kind: EntryKind,
): ToolCommand | null {
  if (matchesShortcut(press, SHORTCUTS.note)) return { kind: "setKind", entryKind: "note" };
  if (matchesShortcut(press, SHORTCUTS.task)) return { kind: "setKind", entryKind: "task" };
  if (matchesShortcut(press, SHORTCUTS.outdent)) return { kind: "outdent" };
  if (matchesShortcut(press, SHORTCUTS.indent)) return { kind: "indent" };
  if (matchesShortcut(press, SHORTCUTS.fold)) return { kind: "setCollapsed", collapsed: true };
  if (matchesShortcut(press, SHORTCUTS.unfold)) return { kind: "setCollapsed", collapsed: false };
  if (matchesShortcut(press, SHORTCUTS.pin)) return { kind: "togglePinned" };
  if (matchesShortcut(press, SHORTCUTS.moveToDate)) return { kind: "moveToDate" };
  if (matchesShortcut(press, SHORTCUTS.copy)) return hasSelection ? null : { kind: "copy" };
  if (matchesShortcut(press, SHORTCUTS.delete)) return { kind: "delete" };
  // Only a task has a status, but the press is still taken, so it can't reach the text as a Return.
  if (matchesShortcut(press, SHORTCUTS.complete)) {
    return kind === "task" ? { kind: "toggleStatus", status: "complete" } : { kind: "ignore" };
  }
  if (matchesShortcut(press, SHORTCUTS.cancel)) {
    return kind === "task" ? { kind: "toggleStatus", status: "cancelled" } : { kind: "ignore" };
  }
  if (matchesShortcut(press, SHORTCUTS.extract)) return { kind: "extract" };
  return null;
}

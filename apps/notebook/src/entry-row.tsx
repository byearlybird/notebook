import { cva } from "class-variance-authority";
import { useEffect, useLayoutEffect, useRef } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { KIND_LABEL } from "./entries/entry-model.ts";
import type { Content } from "./entries/entry-model.ts";
import type { EntryID, EntryKind } from "./entries/entry-schema.ts";
import { EntryToolbar } from "./entry-toolbar.tsx";
import { rowEntryID } from "./row-entry-id.ts";

/**
 * Shared by the input and the display so the text keeps its metrics -- and a
 * completed row keeps its strikethrough -- the moment you click into a row.
 */
const entryText = cva("min-w-0 flex-1 py-1 text-body", {
  variants: {
    status: {
      complete: "text-text-muted",
      incomplete: "",
    },
  },
  defaultVariants: { status: "incomplete" },
});

/**
 * This row's own entry area, flattened into the order it reads down the page,
 * so stepping out of a nested list is the same move as stepping to the next
 * sibling.
 */
function rowsAround(row: HTMLLIElement): HTMLLIElement[] {
  const area = row.closest("[data-entry-root]");
  return area ? [...area.querySelectorAll<HTMLLIElement>("li[data-entry-row]")] : [];
}

/** Typed at the start of a note, `[] ` or `[ ] ` turns it into a task, as in markdown. */
const TASK_PREFIX = /^\[ ?\] /;

/**
 * A shortcut fires only on the bare key. Shift is the exception for Tab, where
 * it selects the opposite direction rather than disqualifying the press.
 */
function isPlainKey(event: KeyboardEvent<HTMLTextAreaElement>, allowShift = false): boolean {
  return (allowShift || !event.shiftKey) && !event.metaKey && !event.ctrlKey && !event.altKey;
}

/** ⌘⇧L, or Ctrl+Shift+L off the Mac -- the checklist shortcut from Apple Notes. */
function isToggleKindKey(event: KeyboardEvent<HTMLTextAreaElement>): boolean {
  return (
    event.key.toLowerCase() === "l" &&
    event.shiftKey &&
    (event.metaKey || event.ctrlKey) &&
    !event.altKey
  );
}

export function EntryRow({
  id,
  content,
  editing,
  onCancel,
  onChangeText,
  onCommit,
  onEnter,
  onFocusEntry,
  onIndent,
  onOutdent,
  onSetKind,
  onStartEdit,
  glyph,
  toolbarExtra,
  children,
}: {
  /** Present only after the row has been filed. */
  id?: EntryID;
  content: Content;
  editing: boolean;
  onCancel?: () => void;
  onChangeText: (text: string) => void;
  onCommit: () => void;
  onEnter: () => void;
  /** Hands editing to the row above or below, wherever it sits in the tree. */
  onFocusEntry?: (id: EntryID) => void;
  onIndent?: () => void;
  onOutdent?: () => void;
  /** `text` replaces the row's text in the same edit, for a conversion typed as a prefix. */
  onSetKind: (kind: EntryKind, text?: string) => void;
  onStartEdit?: () => void;
  /** The mark that leads the row: a task's checkbox, a note's bullet, or a mood's half circle. */
  glyph: ReactNode;
  /** A tool only this row offers, added to its toolbar while it is edited. */
  toolbarExtra?: ReactNode;
  /** This entry's own nested list, if it has children. */
  children?: ReactNode;
}) {
  const rowRef = useRef<HTMLLIElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  /** Where the caret belongs once a stripped task prefix re-renders the text. */
  const caretAfterPrefixRef = useRef<number | null>(null);
  const status = content.kind === "task" ? content.status : "incomplete";

  /** Reports whether the move happened, so a dead end leaves the caret alone. */
  function focusAdjacentRow(step: 1 | -1): boolean {
    const row = rowRef.current;
    if (!row || !onFocusEntry) return false;
    const rows = rowsAround(row);
    const target = rows[rows.indexOf(row) + step];
    const targetId = target ? rowEntryID(target) : null;
    if (!targetId) return false;
    onFocusEntry(targetId);
    return true;
  }

  useEffect(() => {
    if (!editing) return;
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.focus();
    textarea.setSelectionRange(textarea.value.length, textarea.value.length);
  }, [editing]);

  useLayoutEffect(() => {
    if (!editing) return;
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = "0px";
    textarea.style.height = `${textarea.scrollHeight}px`;
  }, [content.text, editing]);

  // Runs on every render: stripping the prefix can leave the text exactly as it
  // was, so there may be no changed value to key this on.
  useLayoutEffect(() => {
    const caret = caretAfterPrefixRef.current;
    if (caret === null) return;
    caretAfterPrefixRef.current = null;
    textareaRef.current?.setSelectionRange(caret, caret);
  });

  return (
    <li ref={rowRef} data-id={id} data-entry-row className="mt-1 -mx-2 first:mt-0">
      <div className="group relative flex items-start gap-2 rounded-content pl-4 transition-colors motion-reduce:transition-none [.drag-chosen>&]:bg-surface-hover">
        {glyph}

        <div className="flex min-w-0 flex-1 px-1">
          {editing ? (
            <textarea
              ref={textareaRef}
              rows={1}
              value={content.text}
              placeholder={KIND_LABEL[content.kind]}
              aria-label={KIND_LABEL[content.kind]}
              className={entryText({
                status,
                className:
                  "resize-none overflow-hidden bg-transparent outline-none placeholder:text-text-disabled pointer-coarse:scroll-mb-16",
              })}
              onChange={(event) => {
                const text = event.target.value;
                const prefix = content.kind === "note" ? TASK_PREFIX.exec(text) : null;
                if (prefix) {
                  const caret = event.target.selectionStart - prefix[0].length;
                  caretAfterPrefixRef.current = Math.max(0, caret);
                  onSetKind("task", text.slice(prefix[0].length));
                } else {
                  onChangeText(text);
                }
              }}
              onBlur={onCommit}
              onKeyDown={(event) => {
                const textarea = event.currentTarget;
                if (isToggleKindKey(event)) {
                  event.preventDefault();
                  onSetKind(content.kind === "task" ? "note" : "task");
                } else if (
                  event.key === "Backspace" &&
                  isPlainKey(event) &&
                  content.kind !== "note" &&
                  textarea.selectionStart === 0 &&
                  textarea.selectionEnd === 0
                ) {
                  // Like a list marker: backspacing into it removes the checkbox or half circle.
                  event.preventDefault();
                  onSetKind("note");
                } else if (event.key === "Enter" && isPlainKey(event)) {
                  event.preventDefault();
                  onEnter();
                } else if (event.key === "Escape" && onCancel) {
                  event.preventDefault();
                  onCancel();
                } else if (
                  (event.key === "ArrowUp" || event.key === "ArrowDown") &&
                  isPlainKey(event)
                ) {
                  if (focusAdjacentRow(event.key === "ArrowUp" ? -1 : 1)) {
                    event.preventDefault();
                  }
                } else if (event.key === "Tab" && isPlainKey(event, true)) {
                  const nest = event.shiftKey ? onOutdent : onIndent;
                  if (nest) {
                    event.preventDefault();
                    nest();
                  }
                }
              }}
            />
          ) : (
            // Mirrors the input's metrics so tapping a row does not shift its text.
            <p
              className={entryText({
                status,
                // A long press lifts the row to drag, so it can't also select text or open the iOS callout.
                className:
                  "cursor-text whitespace-pre-wrap wrap-anywhere pointer-coarse:select-none pointer-coarse:[-webkit-touch-callout:none]",
              })}
              onClick={onStartEdit}
            >
              {content.text}
            </p>
          )}
        </div>

        {editing ? (
          <EntryToolbar
            kind={content.kind}
            onIndent={onIndent}
            onOutdent={onOutdent}
            onSetKind={onSetKind}
            extra={toolbarExtra}
          />
        ) : null}
      </div>

      {/* pr-2 takes back the -mx-2 each nested row bleeds out by, so deeper rows don't push past the right edge. */}
      {children ? <div className="pr-2 pl-8">{children}</div> : null}
    </li>
  );
}

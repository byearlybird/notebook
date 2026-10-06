import { DotsSixVerticalIcon } from "@phosphor-icons/react";
import { cva } from "class-variance-authority";
import { useEffect, useLayoutEffect, useRef } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { TYPE_LABEL } from "./entries.ts";
import type { Content, EntryType } from "./entries.ts";
import { EntryGlyph } from "./entry-glyph.tsx";
import { TypePicker } from "./type-picker.tsx";
import type { TypePickerPlacement } from "./type-picker.tsx";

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

/**
 * A shortcut fires only on the bare key. Shift is the exception for Tab, where
 * it selects the opposite direction rather than disqualifying the press.
 */
function isPlainKey(event: KeyboardEvent<HTMLTextAreaElement>, allowShift = false): boolean {
  return (allowShift || !event.shiftKey) && !event.metaKey && !event.ctrlKey && !event.altKey;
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
  onSetType,
  onStartEdit,
  onToggleStatus,
  typePickerPlacement = "floating",
  children,
}: {
  /** Present only after the row has been filed. */
  id?: string;
  content: Content;
  editing: boolean;
  onCancel?: () => void;
  onChangeText: (text: string) => void;
  onCommit: () => void;
  onEnter: () => void;
  /** Hands editing to the row above or below, wherever it sits in the tree. */
  onFocusEntry?: (id: string) => void;
  onIndent?: () => void;
  onOutdent?: () => void;
  onSetType: (type: EntryType) => void;
  onStartEdit?: () => void;
  onToggleStatus: () => void;
  typePickerPlacement?: TypePickerPlacement;
  /** This entry's own nested list, if it has children. */
  children?: ReactNode;
}) {
  const rowRef = useRef<HTMLLIElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const status = content.type === "task" ? content.status : "incomplete";

  /** Reports whether the move happened, so a dead end leaves the caret alone. */
  function focusAdjacentRow(step: 1 | -1): boolean {
    const row = rowRef.current;
    if (!row || !onFocusEntry) return false;
    const rows = rowsAround(row);
    const targetId = rows[rows.indexOf(row) + step]?.dataset.id;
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

  return (
    <li ref={rowRef} data-id={id} data-entry-row className="mt-1 -mx-2 first:mt-0">
      <div className="group relative flex items-start gap-2 pl-4">
        {id ? (
          <span
            aria-hidden="true"
            className="absolute top-0 -left-3 flex h-8 w-6 cursor-grab items-center justify-center text-text-muted opacity-0 transition-opacity group-hover:opacity-100 active:cursor-grabbing motion-reduce:transition-none drag-handle"
          >
            <DotsSixVerticalIcon />
          </span>
        ) : null}
        <EntryGlyph content={content} onToggleStatus={onToggleStatus} />

        <div className="relative flex min-w-0 flex-1 px-1">
          {editing ? (
            <textarea
              ref={textareaRef}
              rows={1}
              value={content.text}
              placeholder={TYPE_LABEL[content.type]}
              aria-label={TYPE_LABEL[content.type]}
              className={entryText({
                status,
                className:
                  "resize-none overflow-hidden bg-transparent outline-none placeholder:text-text-disabled",
              })}
              onChange={(event) => onChangeText(event.target.value)}
              onBlur={onCommit}
              onKeyDown={(event) => {
                if (event.key === "Enter" && isPlainKey(event)) {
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
                className: "cursor-text whitespace-pre-wrap wrap-anywhere",
              })}
              onClick={onStartEdit}
            >
              {content.text}
            </p>
          )}

          {editing ? (
            <TypePicker placement={typePickerPlacement} value={content.type} onChange={onSetType} />
          ) : null}
        </div>
      </div>

      {children ? <div className="pl-8">{children}</div> : null}
    </li>
  );
}

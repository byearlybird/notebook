import { CheckCircleIcon, CircleIcon } from "@phosphor-icons/react";
import { isCoarsePointer } from "@byearlybird/ui";
import { cva } from "class-variance-authority";
import { useEffect, useEffectEvent, useLayoutEffect, useRef } from "react";
import type { MouseEvent, ReactNode } from "react";
import { absurd } from "../utils/result";
import { KIND_LABEL } from "../libs/entries/entry-model";
import type { Entry } from "../libs/entries/entry-schema";
import {
  caretLeftPx,
  measureCaretLine,
  offsetAtColumn,
  offsetUnderPoint,
  selectedOffsets,
} from "./caret-geometry";
import type { Caret, EntryCommand } from "../libs/entries/entry-commands";
import { commandFor, keyForEdit } from "../libs/entries/entry-keys";
import type { KeyPress, KeyResult } from "../libs/entries/entry-keys";
import { planPaste } from "../libs/entries/entry-paste";
import { platform } from "../platform/platform";
import { EntryText } from "./entry-text";

/**
 * Shared by the input and the display so the text keeps its metrics -- and a
 * completed row keeps its muted colour -- the moment you click into a row.
 */
const entryText = cva("col-start-1 row-start-1 w-full py-1 text-body", {
  variants: {
    status: {
      complete: "text-text-muted",
      incomplete: "",
    },
  },
  defaultVariants: { status: "incomplete" },
});

/**
 * An iPhone's keyboard turns Shift on by itself at the start of a row, for
 * the capital it expects there, so its Return arrives as Shift+Return. A touch
 * keyboard offers no way to ask for a line break, so on a touch screen Shift
 * is dropped from Return; a keyboard attached to a tablet loses Shift+Return.
 */
function asPressed(event: KeyPress): KeyPress {
  if (!isCoarsePointer() || event.key !== "Enter") return event;
  return {
    key: event.key,
    code: event.code,
    shiftKey: false,
    metaKey: event.metaKey,
    ctrlKey: event.ctrlKey,
    altKey: event.altKey,
    isComposing: event.isComposing,
    keyCode: event.keyCode,
  };
}

export function EntryRow({
  entry,
  text,
  treeHeight,
  caret,
  selected,
  selecting,
  nestRoom,
  dispatch,
  glyph,
  foldButton,
  pinButton,
  toolbar,
  children,
}: {
  entry: Entry;
  text: string;
  treeHeight: number;
  caret: Caret | null;
  selected: boolean;
  selecting: boolean;
  nestRoom: number;
  dispatch: (command: EntryCommand) => boolean;
  glyph: ReactNode;
  foldButton?: ReactNode;
  pinButton?: ReactNode;
  toolbar?: ReactNode;
  children?: ReactNode;
}) {
  const { id, kind } = entry;
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  /**
   * The last key press left to the textarea, so the edit it makes isn't taken
   * for a touch keyboard's: Shift+Enter is left alone to insert a line break.
   */
  const nativeKeyRef = useRef<string | null>(null);
  const editing = caret !== null;
  const status = entry.kind === "task" ? entry.status : "incomplete";

  function caretIn(textarea: HTMLTextAreaElement) {
    return {
      text: textarea.value,
      start: textarea.selectionStart,
      end: textarea.selectionEnd,
      measureLine: () => measureCaretLine(textarea),
    };
  }

  /** While rows are selected a plain press adds or removes one; ⌘ starts a selection without a hold. */
  function selectionPress(event: MouseEvent): EntryCommand | null {
    if (event.target instanceof HTMLTextAreaElement) return null;
    if (event.shiftKey) return { kind: "selectTo", id };
    return selecting || event.metaKey ? { kind: "toggleSelected", id } : null;
  }

  function run(result: KeyResult, textarea: HTMLTextAreaElement): boolean {
    switch (result.kind) {
      case "native":
        return false;
      case "command":
        return dispatch(result.command) || result.swallow;
      case "step": {
        const { direction } = result;
        return dispatch({ kind: "step", id, direction, leftPx: caretLeftPx(textarea) });
      }
      default:
        return absurd(result);
    }
  }

  // React's onBeforeInput is a different, older event without inputType, so
  // the browser's own is listened for.
  const runEdit = useEffectEvent((event: InputEvent) => {
    const key = keyForEdit(event.inputType);
    const keyPressed = nativeKeyRef.current;
    nativeKeyRef.current = null;
    if (!key || keyPressed === key) return;
    const textarea = event.currentTarget;
    if (!(textarea instanceof HTMLTextAreaElement)) return;
    const press = {
      key,
      code: "",
      shiftKey: false,
      metaKey: false,
      ctrlKey: false,
      altKey: false,
      // A composition's own edits are insertCompositionText, which names no key.
      isComposing: false,
      keyCode: 0,
    };
    if (run(commandFor(press, caretIn(textarea), entry), textarea)) event.preventDefault();
  });
  useEffect(() => {
    const textarea = textareaRef.current;
    if (!editing || !textarea) return;
    textarea.addEventListener("beforeinput", runEdit);
    return () => textarea.removeEventListener("beforeinput", runEdit);
  }, [editing]);

  const keepCaret = useEffectEvent((caretOffset: number) => {
    dispatch({ kind: "keepCaret", id, caretOffset });
  });
  // The move lands after the write does, by when typing may have moved the
  // caret, so its place is read only as the row goes: nesting or dragging it
  // into another list unmounts it, and the row mounted in its place picks up there.
  useEffect(() => {
    const textarea = textareaRef.current;
    if (!editing || !textarea) return;
    return () => {
      // React's development run of every effect twice cleans up a row that
      // stays in place; only a row really gone hands its caret on.
      if (!textarea.isConnected) keepCaret(textarea.selectionStart);
    };
  }, [editing]);

  useLayoutEffect(() => {
    if (!editing) return;
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = "0px";
    textarea.style.height = `${textarea.scrollHeight}px`;
  }, [text, editing]);

  // Typing leaves the caret the row was given as it was, so only opening the
  // row, or a new placement handed to it, moves the caret here. Before paint,
  // and after the height above is set, so text the row itself rewrote never
  // shows with its caret at the end.
  useLayoutEffect(() => {
    const textarea = textareaRef.current;
    if (caret === null || !textarea) return;
    textarea.focus();
    if (caret.kind === "range") {
      textarea.setSelectionRange(caret.start, caret.end);
      return;
    }
    const offset = offsetAtColumn(textarea, caret.line, caret.leftPx);
    textarea.setSelectionRange(offset, offset);
  }, [caret]);

  return (
    <li data-id={id} data-entry-row data-tree-height={treeHeight} className="mt-1 -mx-2 first:mt-0">
      <div
        data-selected={selected ? "" : undefined}
        data-selecting={selecting ? "" : undefined}
        // Captured, so the text, checkbox and chevron under the press don't act on it as well.
        onMouseDownCapture={(event) => {
          // Shift would otherwise select the text between, and the open row lose focus and close.
          if (selectionPress(event)) event.preventDefault();
        }}
        onClickCapture={(event) => {
          const command = selectionPress(event);
          if (!command) return;
          event.stopPropagation();
          // A link would otherwise open.
          event.preventDefault();
          dispatch(command);
        }}
        className="flex items-start gap-2 rounded-detail pl-2 transition-colors motion-reduce:transition-none data-selected:bg-accent/15 data-selecting:**:cursor-default [.drag-chosen>&]:bg-surface-hover"
      >
        {glyph}

        <div className="grid min-w-0 flex-1 grid-cols-1 items-start px-1">
          {editing ? (
            <textarea
              ref={textareaRef}
              rows={1}
              value={text}
              placeholder={KIND_LABEL[kind]}
              aria-label={KIND_LABEL[kind]}
              className={entryText({
                status,
                className:
                  "resize-none overflow-hidden bg-transparent outline-none placeholder:text-text-disabled pointer-coarse:scroll-mb-20",
              })}
              onChange={(event) => dispatch({ kind: "type", text: event.target.value })}
              onPaste={(event) => {
                const textarea = event.currentTarget;
                const plan = planPaste(
                  caretIn(textarea),
                  event.clipboardData.getData("text/plain"),
                  nestRoom,
                );
                if (plan.kind === "native") return;
                event.preventDefault();
                if (plan.kind === "insert") {
                  dispatch({ kind: "retype", text: plan.text, caretOffset: plan.caretOffset });
                } else {
                  const { keepText, keepTask, rows, caretOffset } = plan;
                  dispatch({ kind: "split", id, keepText, keepTask, rows, caretOffset });
                }
              }}
              onBlur={() => dispatch({ kind: "blur", id })}
              onKeyDown={(event) => {
                const textarea = event.currentTarget;
                const press = asPressed(event.nativeEvent);
                if (run(commandFor(press, caretIn(textarea), entry), textarea)) {
                  event.preventDefault();
                  nativeKeyRef.current = null;
                } else {
                  nativeKeyRef.current = event.key;
                }
              }}
            />
          ) : (
            <p
              className={entryText({
                status,
                // A long press lifts the row to drag, so it can't also select text or open the iOS callout.
                className:
                  "cursor-text whitespace-pre-wrap wrap-anywhere pointer-fine:select-text pointer-coarse:[-webkit-touch-callout:none]",
              })}
              // The input sets the text exactly as this does, so offsets in one hold in the other.
              onClick={(event) => {
                const dragged = selectedOffsets(event.currentTarget);
                const link = event.target instanceof Element ? event.target.closest("a") : null;
                if (link) event.preventDefault();
                if (link && !dragged) {
                  platform.openURL(link.href);
                  return;
                }
                const offset =
                  offsetUnderPoint(event.currentTarget, event.clientX, event.clientY) ??
                  text.length;
                const range = dragged ?? { start: offset, end: offset };
                dispatch({ kind: "open", id, caret: { kind: "range", ...range } });
              }}
            >
              <EntryText text={text} />
              {foldButton}
            </p>
          )}
          {/* A textarea can't hold the button after its text, so a hidden copy laid over it does. */}
          {editing && foldButton ? (
            <p
              className={entryText({
                status,
                className: "pointer-events-none whitespace-pre-wrap wrap-anywhere",
              })}
            >
              <span className="invisible">{text || KIND_LABEL[kind]}</span>
              <span className="pointer-events-auto">{foldButton}</span>
            </p>
          ) : null}
        </div>

        {selecting ? (
          <button
            type="button"
            aria-label="Select"
            aria-pressed={selected}
            className="mt-1.5 mr-2 shrink-0 text-text-muted aria-pressed:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
          >
            {selected ? (
              <CheckCircleIcon weight="fill" className="size-5" />
            ) : (
              <CircleIcon className="size-5" />
            )}
          </button>
        ) : (
          pinButton
        )}
      </div>
      {/* Outside the row's box, whose captured presses would otherwise include its menu's. */}
      {toolbar}

      {/* pr-2 takes back the -mx-2 each nested row bleeds out by, so deeper rows don't push past the right edge. */}
      {children ? <div className="mt-1 pr-2 pl-8">{children}</div> : null}
    </li>
  );
}

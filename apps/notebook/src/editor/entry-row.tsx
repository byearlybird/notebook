import { DotsSixVerticalIcon } from "@phosphor-icons/react";
import { isCoarsePointer } from "@studio/ui";
import { absurd } from "@studio/utils";
import { cva } from "class-variance-authority";
import { useEffect, useEffectEvent, useLayoutEffect, useRef } from "react";
import type { ReactNode } from "react";
import { KIND_LABEL } from "../entries/entry-model";
import type { Entry } from "../entries/entry-schema";
import {
  caretLeftPx,
  measureCaretLine,
  offsetAtColumn,
  offsetUnderPoint,
  selectedOffsets,
} from "./caret-geometry";
import type { Caret, EntryCommand } from "./entry-commands";
import { commandFor, keyForEdit } from "./entry-keys";
import type { KeyPress, KeyResult } from "./entry-keys";
import { planPaste } from "./entry-paste";

/**
 * Shared by the input and the display so the text keeps its metrics -- and a
 * completed row keeps its strikethrough -- the moment you click into a row.
 */
const entryText = cva("min-w-0 flex-1 py-1 text-body", {
  variants: {
    status: {
      complete: "text-text-muted",
      cancelled: "text-text-muted line-through",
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

/**
 * One row: plain text until it is opened, and a textarea while it is. Its keys
 * and edits become commands for the editor (`commandFor`), which knows the rows
 * around this one; the row itself knows only its own text and where its caret is.
 */
export function EntryRow({
  entry,
  text,
  treeHeight,
  caret,
  selected,
  nestRoom,
  dispatch,
  onCopy,
  onMoveToDate,
  glyph,
  toolbar,
  children,
}: {
  /** The entry as stored: its kind and status show a change made elsewhere while the row is open. */
  entry: Entry;
  /** What the row shows: the edit in progress while it is open, else the stored text. */
  text: string;
  /** Levels this row's tree spans, collapsed rows included, for dragging to check against the nesting cap. */
  treeHeight: number;
  /** Where the caret goes as the row opens for editing; null when it isn't being edited. */
  caret: Caret | null;
  /** Whether the row is among those selected whole. */
  selected: boolean;
  /** How many levels the nesting limit leaves under this row, for a pasted list to nest in. */
  nestRoom: number;
  /** Runs a command and says whether it changed anything, so a key that did nothing is left to the textarea. */
  dispatch: (command: EntryCommand) => boolean;
  /** Puts the row on the clipboard, failing on its own terms; absent when there's nothing to copy. */
  onCopy?: () => unknown;
  /** Opens the date picker; absent on a row that can't be filed elsewhere. */
  onMoveToDate?: () => void;
  /** The mark that leads the row: a task's checkbox or a note's bullet. */
  glyph: ReactNode;
  /** The row's `EntryToolbar`, built by the area while the row is edited. */
  toolbar?: ReactNode;
  /** This entry's own nested list, if it has children. */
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

  function runIfPresent(action: (() => unknown) | undefined): boolean {
    action?.();
    return action !== undefined;
  }

  /** Reports whether the press was taken, so the textarea keeps any that wasn't. */
  function run(result: KeyResult, textarea: HTMLTextAreaElement): boolean {
    switch (result.kind) {
      case "native":
        return false;
      case "ignore":
        return true;
      case "command":
        return dispatch(result.command) || result.swallow;
      case "step": {
        const { direction } = result;
        return dispatch({ kind: "step", id, direction, leftPx: caretLeftPx(textarea) });
      }
      case "copy":
        return runIfPresent(onCopy);
      case "moveToDate":
        return runIfPresent(onMoveToDate);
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
    // A key press already had its say over this edit.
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
    // A caret arriving from another row lands where it was across the screen,
    // which only this row's own laid-out text can say.
    const offset = offsetAtColumn(textarea, caret.line, caret.leftPx);
    textarea.setSelectionRange(offset, offset);
  }, [caret]);

  return (
    <li data-id={id} data-entry-row data-tree-height={treeHeight} className="mt-1 -mx-2 first:mt-0">
      <div
        data-selected={selected ? "" : undefined}
        className="group relative flex items-start gap-2 rounded-detail pl-2 transition-colors motion-reduce:transition-none data-selected:bg-accent/15 [.drag-chosen>&]:bg-surface-hover"
      >
        {/* A mouse's shortcut past the hold to drag, sitting in the gutter so the glyph lines up with the day's heading; touch has no hover to reveal it. */}
        <span
          aria-hidden
          data-drag-handle
          className="absolute top-2 -left-2 hidden cursor-grab text-text-muted opacity-0 transition-opacity group-hover:opacity-100 motion-reduce:transition-none pointer-fine:flex"
        >
          <DotsSixVerticalIcon className="size-4" />
        </span>
        {glyph}

        <div className="flex min-w-0 flex-1 px-1">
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
                  "resize-none overflow-hidden bg-transparent outline-none placeholder:text-text-disabled pointer-coarse:scroll-mb-16",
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
            // Mirrors the input's metrics so tapping a row does not shift its text.
            <p
              className={entryText({
                status,
                // A long press lifts the row to drag, so it can't also select text or open the iOS callout.
                className:
                  "cursor-text whitespace-pre-wrap wrap-anywhere pointer-fine:select-text pointer-coarse:[-webkit-touch-callout:none]",
              })}
              // The input sets the text exactly as this does, so the row
              // opens with what a drag across it selected still selected, or
              // with the caret where the click landed; off the text, at the end.
              onClick={(event) => {
                const dragged = selectedOffsets(event.currentTarget);
                const offset =
                  offsetUnderPoint(event.currentTarget, event.clientX, event.clientY) ??
                  text.length;
                const range = dragged ?? { start: offset, end: offset };
                dispatch({ kind: "open", id, caret: { kind: "range", ...range } });
              }}
            >
              {text}
            </p>
          )}
        </div>

        {toolbar}
      </div>

      {/* pr-2 takes back the -mx-2 each nested row bleeds out by, so deeper rows don't push past the right edge. */}
      {children ? <div className="pr-2 pl-8">{children}</div> : null}
    </li>
  );
}

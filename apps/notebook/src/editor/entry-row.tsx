import { DotsSixVerticalIcon } from "@phosphor-icons/react";
import { isCoarsePointer } from "@studio/ui";
import { absurd } from "@studio/utils";
import { cva } from "class-variance-authority";
import { useEffect, useEffectEvent, useLayoutEffect, useRef } from "react";
import type { ReactNode } from "react";
import { KIND_LABEL } from "../entries/entry-model";
import type { Content } from "../entries/entry-model";
import type { EntryID } from "../entries/entry-schema";
import {
  caretLeftPx,
  measureCaretLine,
  offsetOnEdgeLine,
  offsetUnderPoint,
} from "./caret-geometry";
import { commandFor, keyForEdit } from "./entry-keys";
import type { EditorCommand, EntryTools, KeyPress } from "./entry-keys";
import { planPaste } from "./entry-paste";
import { rowEntryID } from "./row-entry-id";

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
 * This row's own entry area, flattened into the order it reads down the page,
 * so stepping out of a nested list is the same move as stepping to the next
 * sibling.
 */
function rowsAround(row: HTMLLIElement): HTMLLIElement[] {
  const area = row.closest("[data-entry-root]");
  return area ? [...area.querySelectorAll<HTMLLIElement>("li[data-entry-row]")] : [];
}

/**
 * Where a caret stepping into target from the row below (step -1) or above
 * (step 1) lands: on target's nearest line, in the column it left. Falls back
 * to the near end of the text when that line can't be measured.
 */
function caretEntering(target: HTMLLIElement, step: 1 | -1, leftPx: number): number {
  // The row's own text comes before any nested row's, so the first match is its own.
  const text = target.querySelector<HTMLElement>("[data-entry-text]");
  if (!text) return 0;
  const offset = offsetOnEdgeLine(text, step === -1 ? "last" : "first", leftPx);
  if (offset !== null) return offset;
  return step === -1 ? (text.textContent ?? "").length : 0;
}

/** Typed at the start of a note, `[] ` or `[ ] ` turns it into a task, as in markdown. */
const TASK_PREFIX = /^\[ ?\] /;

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

function runIfPresent(action: (() => void) | undefined): boolean {
  if (!action) return false;
  action();
  return true;
}

export function EntryRow({
  id,
  treeHeight,
  content,
  caretOffset,
  onChangeText,
  onCommit,
  onEnter,
  onEnterAbove,
  onSplit,
  onMergeInto,
  onFocusEntry,
  onCaretKept,
  onStartEdit,
  glyph,
  tools,
  toolbar,
  children,
}: {
  id: EntryID;
  /** Levels this row's tree spans, collapsed rows included, for dragging to check against the nesting cap. */
  treeHeight: number;
  content: Content;
  /** Where the caret goes when the row opens for editing; null when it isn't being edited. */
  caretOffset: number | null;
  onChangeText: (text: string) => void;
  onCommit: () => void;
  onEnter: () => void;
  /** Enter at the start of the text: a new row opens above this one. */
  onEnterAbove: () => void;
  /**
   * Enter inside the text, or a paste of several lines: this row keeps
   * keepText and each of partTexts becomes a row of its kind below it, the
   * last taking the caret at caretOffset.
   */
  onSplit: (keepText: string, partTexts: string[], caretOffset: number) => void;
  /** Backspace at the start of the text: this row joins the end of the row above, intoId. */
  onMergeInto?: (intoId: EntryID) => void;
  /** Hands editing to the row above or below, wherever it sits in the tree. */
  onFocusEntry: (id: EntryID, caretOffset: number) => void;
  /**
   * Where the caret was when the row unmounted while still being edited, as
   * nesting or dragging it into another list does, so the row mounted in its
   * place picks up there.
   */
  onCaretKept: (caretOffset: number) => void;
  /** Opens the row with the caret at caretOffset, where it was clicked. */
  onStartEdit: (caretOffset: number) => void;
  /** The mark that leads the row: a task's checkbox or a note's bullet. */
  glyph: ReactNode;
  /** What the toolbar's buttons do, and so the row's shortcuts for them. */
  tools: EntryTools;
  /** The row's `EntryToolbar`, built by the area while the row is edited. */
  toolbar?: ReactNode;
  /** This entry's own nested list, if it has children. */
  children?: ReactNode;
}) {
  const rowRef = useRef<HTMLLIElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  /**
   * The last key press left to the textarea, so the edit it makes isn't taken
   * for a touch keyboard's: Shift+Enter is left alone to insert a line break.
   */
  const nativeKeyRef = useRef<string | null>(null);
  /** Where the caret belongs once text set by the row itself, not typed, re-renders. */
  const pendingCaretRef = useRef<number | null>(null);
  const editing = caretOffset !== null;
  const status = content.kind === "task" ? content.status : "incomplete";

  function adjacentRow(step: 1 | -1): { row: HTMLLIElement; id: EntryID } | null {
    const row = rowRef.current;
    if (!row) return null;
    const rows = rowsAround(row);
    const target = rows[rows.indexOf(row) + step];
    const id = target ? rowEntryID(target) : null;
    return target && id ? { row: target, id } : null;
  }

  /** Reports whether the move happened, so a dead end leaves the caret alone. */
  function focusAdjacentRow(step: 1 | -1): boolean {
    const textarea = textareaRef.current;
    const target = adjacentRow(step);
    if (!textarea || !target) return false;
    onFocusEntry(target.id, caretEntering(target.row, step, caretLeftPx(textarea)));
    return true;
  }

  function mergeIntoRowAbove(): boolean {
    const target = adjacentRow(-1);
    if (!target || !onMergeInto) return false;
    onMergeInto(target.id);
    return true;
  }

  function caretIn(textarea: HTMLTextAreaElement) {
    return {
      text: textarea.value,
      start: textarea.selectionStart,
      end: textarea.selectionEnd,
      measureLine: () => measureCaretLine(textarea),
    };
  }

  /** Reports whether the command was carried out, so the textarea keeps any press it wasn't. */
  function runCommand(command: EditorCommand): boolean {
    switch (command.kind) {
      case "native":
        return false;
      case "setKind":
        tools.onSetKind(command.entryKind);
        return true;
      case "clearKind":
        tools.onSetKind("note");
        return true;
      case "mergeUp":
        return mergeIntoRowAbove();
      case "newBelow":
        onEnter();
        return true;
      case "newAbove":
        onEnterAbove();
        return true;
      case "split":
        onSplit(command.keepText, [command.splitText], 0);
        return true;
      case "focus":
        return focusAdjacentRow(command.step);
      case "indent":
        return runIfPresent(tools.onIndent);
      case "outdent":
        return runIfPresent(tools.onOutdent);
      case "setCollapsed":
        if (!tools.onSetCollapsed) return false;
        tools.onSetCollapsed(command.collapsed);
        return true;
      case "togglePinned":
        return runIfPresent(tools.onTogglePinned);
      case "moveToDate":
        return runIfPresent(tools.onMoveToDate);
      case "copy":
        // Unlike the button, no check confirms it: the paste does.
        if (!tools.onCopy) return false;
        void tools.onCopy();
        return true;
      case "delete":
        return runIfPresent(tools.onDelete);
      case "toggleStatus":
        tools.onToggleStatus(command.status);
        return true;
      case "leave":
        // Leaving the textarea commits the row, as clicking away does.
        textareaRef.current?.blur();
        return true;
      case "ignore":
        return true;
      default:
        return absurd(command);
    }
  }

  // Typing leaves caretOffset as it was, so only opening the row, or a new
  // placement handed to it, moves the caret here.
  useEffect(() => {
    const textarea = textareaRef.current;
    if (caretOffset === null || !textarea) return;
    textarea.focus();
    textarea.setSelectionRange(caretOffset, caretOffset);
  }, [caretOffset]);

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
    if (runCommand(commandFor(press, caretIn(textarea), content.kind))) event.preventDefault();
  });
  useEffect(() => {
    const textarea = textareaRef.current;
    if (!editing || !textarea) return;
    textarea.addEventListener("beforeinput", runEdit);
    return () => textarea.removeEventListener("beforeinput", runEdit);
  }, [editing]);

  const keepCaret = useEffectEvent(onCaretKept);
  // The move lands after the write does, by when typing may have moved the
  // caret, so its place is read only as the row goes.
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
  }, [content.text, editing]);

  // Runs on every render: stripping the prefix can leave the text exactly as it
  // was, so there may be no changed value to key this on.
  useLayoutEffect(() => {
    const caret = pendingCaretRef.current;
    if (caret === null) return;
    pendingCaretRef.current = null;
    textareaRef.current?.setSelectionRange(caret, caret);
  });

  return (
    <li
      ref={rowRef}
      data-id={id}
      data-entry-row
      data-tree-height={treeHeight}
      className="mt-1 -mx-2 first:mt-0"
    >
      <div className="group relative flex items-start gap-2 rounded-detail pl-2 transition-colors motion-reduce:transition-none [.drag-chosen>&]:bg-surface-hover">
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
                  pendingCaretRef.current = Math.max(0, caret);
                  tools.onSetKind("task", text.slice(prefix[0].length));
                } else {
                  onChangeText(text);
                }
              }}
              onPaste={(event) => {
                const textarea = event.currentTarget;
                const plan = planPaste(
                  caretIn(textarea),
                  event.clipboardData.getData("text/plain"),
                );
                if (plan.kind === "native") return;
                event.preventDefault();
                if (plan.kind === "insert") {
                  pendingCaretRef.current = plan.caretOffset;
                  onChangeText(plan.text);
                } else {
                  onSplit(plan.keepText, plan.partTexts, plan.caretOffset);
                }
              }}
              onBlur={onCommit}
              onKeyDown={(event) => {
                const press = asPressed(event.nativeEvent);
                const command = commandFor(press, caretIn(event.currentTarget), content.kind);
                if (runCommand(command)) {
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
              data-entry-text
              className={entryText({
                status,
                // A long press lifts the row to drag, so it can't also select text or open the iOS callout.
                className:
                  "cursor-text whitespace-pre-wrap wrap-anywhere pointer-fine:select-text pointer-coarse:[-webkit-touch-callout:none]",
              })}
              // The input sets the text exactly as this does, so the caret
              // opens where the click landed; off the text, it goes to the end.
              onClick={(event) =>
                onStartEdit(
                  offsetUnderPoint(event.currentTarget, event.clientX, event.clientY) ??
                    content.text.length,
                )
              }
            >
              {content.text}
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

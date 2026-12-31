import { isCoarsePointer } from "@byearlybird/ui";
import { cx } from "class-variance-authority";
import { history, redo, undo } from "prosemirror-history";
import { EditorState, Plugin, TextSelection } from "prosemirror-state";
import type { Transaction } from "prosemirror-state";
import { Decoration, DecorationSet, EditorView } from "prosemirror-view";
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import type { Caret, EntryCommand } from "../libs/entries/entry-commands";
import { commandFor, keyForEdit, matchesShortcut, REDO, UNDO } from "../libs/entries/entry-keys";
import type { CaretInText, KeyedEntry, KeyPress, KeyResult } from "../libs/entries/entry-keys";
import { findLinks, linkAround } from "../libs/entries/entry-links";
import { KIND_LABEL } from "../libs/entries/entry-model";
import { planPaste } from "../libs/entries/entry-paste";
import { platform } from "../platform/platform";
import { absurd } from "../utils/result";
import { docOf } from "./entry-doc";
import { LinkToolbar } from "./link-toolbar";

const typedLinks = new Plugin({
  props: {
    decorations: ({ doc, selection }) => {
      const caretLink = linkAround(doc.textContent, selection.from, selection.to);
      return DecorationSet.create(
        doc,
        findLinks(doc.textContent).map(({ start, end }) =>
          Decoration.inline(start, end, {
            class: cx(
              "text-accent underline",
              start === caretLink?.start && "[anchor-name:--caret-link]",
            ),
          }),
        ),
      );
    },
  },
});

const plugins = [history(), typedLinks];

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

/** A touch keyboard's edit, as the key it stands for. */
function pressOf(key: string): KeyPress {
  return {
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
}

function caretIn(view: EditorView): CaretInText {
  const { doc, selection } = view.state;
  return {
    text: doc.textContent,
    start: selection.from,
    end: selection.to,
    measureLine: () => ({ first: view.endOfTextblock("up"), last: view.endOfTextblock("down") }),
  };
}

function insertText(view: EditorView, text: string): void {
  view.dispatch(view.state.tr.insertText(text).scrollIntoView());
}

function offsetAtColumn(view: EditorView, line: "first" | "last", leftPx: number): number {
  const lineEdge = line === "first" ? 0 : view.state.doc.content.size;
  const { top, bottom } = view.coordsAtPos(lineEdge);
  return view.posAtCoords({ left: leftPx, top: (top + bottom) / 2 })?.pos ?? lineEdge;
}

function showText(view: EditorView, text: string, caret: Caret): void {
  const doc = docOf(text);
  // Reset only for text the row didn't type itself, so what was typed can still be undone.
  if (!doc.eq(view.state.doc)) view.updateState(EditorState.create({ doc, plugins }));
  view.focus();
  const { start, end } =
    caret.kind === "range"
      ? caret
      : { start: offsetAtColumn(view, caret.line, caret.leftPx), end: undefined };
  const { tr } = view.state;
  view.dispatch(tr.setSelection(TextSelection.create(tr.doc, start, end)).scrollIntoView());
}

export function EntryInput({
  entry,
  text,
  caret,
  nestRoom,
  dispatch,
  className,
}: {
  entry: KeyedEntry;
  text: string;
  caret: Caret;
  nestRoom: number;
  dispatch: (command: EntryCommand) => boolean;
  className: string;
}) {
  const { id, kind } = entry;
  const elementRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  /**
   * The last key press left to the browser, so the edit it makes isn't taken
   * for a touch keyboard's: Shift+Enter is left alone to insert a line break.
   */
  const nativeKeyRef = useRef<string | null>(null);
  const [linkURL, setLinkURL] = useState<string | null>(null);

  function run(result: KeyResult, view: EditorView): boolean {
    switch (result.kind) {
      case "native":
        return false;
      case "command":
        return dispatch(result.command) || result.swallow;
      case "step": {
        const { left } = view.coordsAtPos(view.state.selection.from);
        return dispatch({ kind: "step", id, direction: result.direction, leftPx: left });
      }
      default:
        return absurd(result);
    }
  }

  function runHistory(event: KeyboardEvent, view: EditorView): boolean {
    if (matchesShortcut(event, UNDO)) undo(view.state, view.dispatch);
    else if (matchesShortcut(event, REDO)) redo(view.state, view.dispatch);
    else return false;
    return true;
  }

  /** Returning true keeps the press from ProseMirror. */
  const pressKey = useEffectEvent((view: EditorView, event: KeyboardEvent): boolean => {
    const taken =
      run(commandFor(asPressed(event), caretIn(view), entry), view) || runHistory(event, view);
    if (taken) {
      event.preventDefault();
      nativeKeyRef.current = null;
      return true;
    }
    nativeKeyRef.current = event.key;
    // ProseMirror blocks Return, or on iOS sends it again 200 ms later, so it never sees one.
    return event.key === "Enter";
  });

  const runEdit = useEffectEvent((view: EditorView, { inputType }: InputEvent): boolean => {
    const keyPressed = nativeKeyRef.current;
    nativeKeyRef.current = null;
    if (inputType === "historyUndo") undo(view.state, view.dispatch);
    if (inputType === "historyRedo") redo(view.state, view.dispatch);
    // The system's text menu offers styles the text can't hold.
    if (/^(history|format)/.test(inputType)) return true;
    const key = keyForEdit(inputType);
    if (!key) return false;
    const isTouchEdit = keyPressed !== key;
    if (isTouchEdit && run(commandFor(pressOf(key), caretIn(view), entry), view)) return true;
    if (key !== "Enter") return false;
    // The browser would insert an element, where a line break is a character of the text.
    insertText(view, "\n");
    return true;
  });

  const paste = useEffectEvent((view: EditorView, pasted: string): void => {
    // An image, say, has no text to put in place of what is selected.
    if (pasted === "") return;
    const plan = planPaste(caretIn(view), pasted, nestRoom);
    switch (plan.kind) {
      case "native":
        return insertText(view, pasted);
      case "insert": {
        const { tr } = view.state;
        tr.insertText(plan.text, 0, tr.doc.content.size);
        tr.setSelection(TextSelection.create(tr.doc, plan.caretOffset));
        return view.dispatch(tr.scrollIntoView());
      }
      case "split": {
        const { keepText, keepTask, rows, caretOffset } = plan;
        dispatch({ kind: "split", id, keepText, keepTask, rows, caretOffset });
        return;
      }
      default:
        return absurd(plan);
    }
  });

  const apply = useEffectEvent((view: EditorView, transaction: Transaction): void => {
    view.updateState(view.state.apply(transaction));
    const { text: textNow, start, end } = caretIn(view);
    setLinkURL(linkAround(textNow, start, end)?.url ?? null);
    if (transaction.docChanged) dispatch({ kind: "type", text: textNow });
  });

  const blur = useEffectEvent(() => {
    dispatch({ kind: "blur", id });
  });

  useLayoutEffect(() => {
    if (!elementRef.current) return;
    const view: EditorView = new EditorView(
      { mount: elementRef.current },
      {
        state: EditorState.create({ doc: docOf(""), plugins }),
        dispatchTransaction: (transaction) => apply(view, transaction),
        handleScrollToSelection: ({ dom }) => {
          // Unlike ProseMirror's own, it heeds the margin that keeps the row clear of the toolbar.
          dom.scrollIntoView({ block: "nearest" });
          return true;
        },
        handleClick: (_, offset, event) => {
          const link = event.metaKey
            ? linkAround(view.state.doc.textContent, offset, offset)
            : null;
          if (!link) return false;
          platform.openURL(link.url);
          return true;
        },
        handlePaste: (_, event) => {
          paste(view, event.clipboardData?.getData("text/plain") ?? "");
          return true;
        },
        handleDrop: (_, event, _slice, moved) => {
          const at = view.posAtCoords({ left: event.clientX, top: event.clientY });
          if (moved || !at) return false;
          const { tr } = view.state;
          view.dispatch(tr.setSelection(TextSelection.create(tr.doc, at.pos)));
          paste(view, event.dataTransfer?.getData("text/plain") ?? "");
          return true;
        },
        handleDOMEvents: {
          keydown: pressKey,
          beforeinput: (_, event) => {
            if (!runEdit(view, event)) return false;
            event.preventDefault();
            return true;
          },
          blur: () => {
            blur();
            return false;
          },
        },
      },
    );
    viewRef.current = view;
    return () => {
      viewRef.current = null;
      view.destroy();
    };
  }, []);

  // Typing leaves the caret the row was given as it was, so only opening the row, or a new
  // placement handed to it, rewrites the text and moves the caret here. Before paint, so text the
  // row itself rewrote never shows with its caret at the end.
  const show = useEffectEvent((next: Caret) => {
    if (viewRef.current) showText(viewRef.current, text, next);
  });
  useLayoutEffect(() => show(caret), [caret]);

  const keepCaret = useEffectEvent((caretOffset: number) => {
    dispatch({ kind: "keepCaret", id, caretOffset });
  });
  // The move lands after the write does, by when typing may have moved the
  // caret, so its place is read only as the row goes: nesting or dragging it
  // into another list unmounts it, and the row mounted in its place picks up there.
  useEffect(() => {
    const element = elementRef.current;
    const view = viewRef.current;
    if (!element || !view) return;
    return () => {
      // React's development run of every effect twice cleans up a row that
      // stays in place; only a row really gone hands its caret on.
      if (!element.isConnected) keepCaret(view.state.selection.from);
    };
  }, []);

  return (
    <>
      <div
        ref={elementRef}
        role="textbox"
        aria-multiline="true"
        aria-label={KIND_LABEL[kind]}
        data-placeholder={text === "" ? KIND_LABEL[kind] : undefined}
        autoCapitalize="sentences"
        autoCorrect="on"
        spellCheck
        className={className}
      />
      {linkURL === null ? null : <LinkToolbar linkURL={linkURL} />}
    </>
  );
}

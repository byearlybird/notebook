import { isCoarsePointer } from "@byearlybird/ui";
import { cx } from "class-variance-authority";
import { Slice } from "prosemirror-model";
import { history, redo, undo } from "prosemirror-history";
import { EditorState, Plugin, TextSelection } from "prosemirror-state";
import type { Transaction } from "prosemirror-state";
import { Decoration, DecorationSet, EditorView } from "prosemirror-view";
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { Caret, EntryCommand } from "../libs/entries/entry-commands";
import {
  commandFor,
  keyForEdit,
  matchesShortcut,
  REDO,
  styleForEdit,
  styleForPress,
  UNDO,
} from "../libs/entries/entry-keys";
import type { CaretInText, KeyedEntry, KeyPress, KeyResult } from "../libs/entries/entry-keys";
import { findLinks, linkAround } from "../libs/entries/entry-links";
import { KIND_LABEL } from "../libs/entries/entry-model";
import { planPaste } from "../libs/entries/entry-paste";
import { NO_TEXT } from "../libs/entries/rich-text";
import type { RichText, TextStyle } from "../libs/entries/rich-text";
import { readMarkdown } from "../libs/entries/text-markdown";
import { platform } from "../platform/platform";
import { absurd } from "../utils/result";
import { activeStyles, docOf, textIn, toggleStyle } from "./entry-doc";
import { LinkToolbar } from "./link-toolbar";
import { StyleTools } from "./style-tools";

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
    ...textIn(doc.content),
    start: selection.from,
    end: selection.to,
    measureLine: () => ({ first: view.endOfTextblock("up"), last: view.endOfTextblock("down") }),
  };
}

/** The slice is read from the HTML, so its look counts only where it spells the same words. */
function pastedText(pasted: string, data: DataTransfer | null, slice: Slice): RichText {
  if (data?.getData("text/html")) return { ...textIn(slice.content), text: pasted };
  const read = readMarkdown(pasted);
  // A slice of plain text already looks like the text it lands in.
  return read.pieces ? read : { ...textIn(slice.content), text: pasted };
}

function insertText(view: EditorView, text: RichText): void {
  const inserted = new Slice(docOf(text).content, 0, 0);
  view.dispatch(view.state.tr.replaceSelection(inserted).scrollIntoView());
}

function offsetAtColumn(view: EditorView, line: "first" | "last", leftPx: number): number {
  const lineEdge = line === "first" ? 0 : view.state.doc.content.size;
  const { top, bottom } = view.coordsAtPos(lineEdge);
  return view.posAtCoords({ left: leftPx, top: (top + bottom) / 2 })?.pos ?? lineEdge;
}

function showText(view: EditorView, text: RichText, caret: Caret): void {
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

type TextTools = { styles: TextStyle[]; linkURL: string | null };

function toolsFor(view: EditorView): TextTools {
  const { text, start, end } = caretIn(view);
  return { styles: activeStyles(view.state), linkURL: linkAround(text, start, end)?.url ?? null };
}

function sameTools(left: TextTools, right: TextTools): boolean {
  return left.linkURL === right.linkURL && left.styles.join() === right.styles.join();
}

export function EntryInput({
  entry,
  text,
  caret,
  nestRoom,
  dispatch,
  toolbar,
  className,
}: {
  entry: KeyedEntry;
  text: RichText;
  caret: Caret;
  nestRoom: number;
  dispatch: (command: EntryCommand) => boolean;
  toolbar: (styleTools: ReactNode) => ReactNode;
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
  const [tools, setTools] = useState<TextTools>({ styles: [], linkURL: null });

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

  function toggle(view: EditorView, style: TextStyle): void {
    view.dispatch(toggleStyle(view.state, style));
  }

  function runStyle(event: KeyboardEvent, view: EditorView): boolean {
    const style = styleForPress(event);
    if (style) toggle(view, style);
    return style !== null;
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
      run(commandFor(asPressed(event), caretIn(view), entry), view) ||
      runStyle(event, view) ||
      runHistory(event, view);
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
    const style = styleForEdit(inputType);
    if (style) toggle(view, style);
    // The system's text menu offers styles the text can't hold, such as underline.
    if (/^(history|format)/.test(inputType)) return true;
    const key = keyForEdit(inputType);
    if (!key) return false;
    const isTouchEdit = keyPressed !== key;
    if (isTouchEdit && run(commandFor(pressOf(key), caretIn(view), entry), view)) return true;
    if (key !== "Enter") return false;
    // The browser would insert an element, where a line break is a character of the text.
    view.dispatch(view.state.tr.insertText("\n").scrollIntoView());
    return true;
  });

  const paste = useEffectEvent(
    (view: EditorView, data: DataTransfer | null, slice: Slice): void => {
      const pasted = data?.getData("text/plain") ?? "";
      // An image, say, has no text to put in place of what is selected.
      if (pasted === "") return;
      const plan = planPaste(caretIn(view), pasted, nestRoom);
      switch (plan.kind) {
        case "native":
          return insertText(view, pastedText(pasted, data, slice));
        case "insert": {
          const { tr } = view.state;
          tr.replaceWith(0, tr.doc.content.size, docOf(plan).children);
          tr.setSelection(TextSelection.create(tr.doc, plan.caretOffset));
          return view.dispatch(tr.scrollIntoView());
        }
        case "split": {
          const { keep, rows, caretOffset } = plan;
          dispatch({ kind: "split", id, keep, rows, caretOffset });
          return;
        }
        default:
          return absurd(plan);
      }
    },
  );

  const apply = useEffectEvent((view: EditorView, transaction: Transaction): void => {
    view.updateState(view.state.apply(transaction));
    const next = toolsFor(view);
    setTools((shown) => (sameTools(shown, next) ? shown : next));
    if (transaction.docChanged) dispatch({ kind: "type", ...textIn(view.state.doc.content) });
  });

  const blur = useEffectEvent(() => {
    dispatch({ kind: "blur", id });
  });

  useLayoutEffect(() => {
    if (!elementRef.current) return;
    const view: EditorView = new EditorView(
      { mount: elementRef.current },
      {
        state: EditorState.create({ doc: docOf(NO_TEXT), plugins }),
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
        handlePaste: (_, event, slice) => {
          paste(view, event.clipboardData, slice);
          return true;
        },
        handleDrop: (_, event, slice, moved) => {
          const at = view.posAtCoords({ left: event.clientX, top: event.clientY });
          if (moved || !at) return false;
          const { tr } = view.state;
          view.dispatch(tr.setSelection(TextSelection.create(tr.doc, at.pos)));
          paste(view, event.dataTransfer, slice);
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

  const { styles, linkURL } = tools;
  return (
    <>
      <div
        ref={elementRef}
        role="textbox"
        aria-multiline="true"
        aria-label={KIND_LABEL[kind]}
        data-placeholder={text.text === "" ? KIND_LABEL[kind] : undefined}
        autoCapitalize="sentences"
        autoCorrect="on"
        spellCheck
        className={className}
      />
      {toolbar(
        <StyleTools
          active={styles}
          onToggle={(style) => {
            if (viewRef.current) toggle(viewRef.current, style);
          }}
        />,
      )}
      {linkURL === null ? null : <LinkToolbar linkURL={linkURL} />}
    </>
  );
}

import { cx } from "class-variance-authority";
import { atom } from "nanostores";
import type { ReadableAtom } from "nanostores";
import { Slice } from "prosemirror-model";
import { EditorState, Plugin, TextSelection } from "prosemirror-state";
import type { Transaction } from "prosemirror-state";
import { Decoration, DecorationSet, EditorView } from "prosemirror-view";
import type {
  Editing,
  EditorState as EntryEditorState,
  EntryCommand,
} from "../libs/entries/entry-commands";
import { commandFor, keyForEdit, styleForEdit, styleForPress } from "../libs/entries/entry-keys";
import type { CaretInText, KeyedEntry, KeyPress, KeyResult } from "../libs/entries/entry-keys";
import { findLinks, linkAround } from "../libs/entries/entry-links";
import { planPaste } from "../libs/entries/entry-paste";
import type { EntryID } from "../libs/entries/entry-schema";
import { NO_TEXT, withLookOf } from "../libs/entries/rich-text";
import type { RichText, TextStyle } from "../libs/entries/rich-text";
import { readMarkdown } from "../libs/entries/text-markdown";
import { absurd } from "../utils/result";
import { activeStyles, docOf, textIn, toggleStyle } from "./entry-doc";

type TextTools = { styles: TextStyle[]; linkURL: string | null };

export type EntryField = {
  /** The styles and link at the selection. */
  tools: ReadableAtom<TextTools>;
  toggleStyle: (style: TextStyle) => void;
  destroy: () => void;
};

export type FieldEditor = {
  state: ReadableAtom<EntryEditorState>;
  /**
   * Returns whether the command changed anything, so a key that did nothing can be left to the
   * browser.
   */
  dispatch: (command: EntryCommand) => boolean;
  /** `nestRoom` is how many levels deeper a pasted list may nest. */
  rowOf: (id: EntryID) => (KeyedEntry & { nestRoom: number }) | null;
};

type FieldOptions = {
  openURL: (url: string) => void;
  isCoarsePointer: () => boolean;
  /** How much of the page's foot the touch keyboard covers. */
  keyboardInsetPx: ReadableAtom<number>;
};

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

const plugins = [typedLinks];

/** Keeps the caret clear of the day's stuck heading above and the toolbar below. */
const CARET_CLEARANCE_PX = { top: 48, right: 5, bottom: 80, left: 5 };

/**
 * Makes `element` the text of the open row `id`, and focuses it. The editor's state is what it shows:
 * whatever is typed or selected goes there, and whatever else changes there comes back.
 */
export function mountEntryField(
  element: HTMLElement,
  id: EntryID,
  { state, dispatch, rowOf }: FieldEditor,
  { openURL, isCoarsePointer, keyboardInsetPx }: FieldOptions,
): EntryField {
  /**
   * The last key press left to the browser, so the edit it makes isn't taken
   * for a touch keyboard's: Shift+Enter is left alone to insert a line break.
   */
  let nativeKey: string | null = null;

  const view: EditorView = new EditorView(
    { mount: element },
    {
      state: EditorState.create({ doc: docOf(NO_TEXT), plugins }),
      dispatchTransaction: apply,
      scrollThreshold: CARET_CLEARANCE_PX,
      scrollMargin: CARET_CLEARANCE_PX,
      handleClick: (_, offset, event) => {
        const link = event.metaKey ? linkAround(view.state.doc.textContent, offset, offset) : null;
        if (!link) return false;
        openURL(link.url);
        return true;
      },
      handlePaste: (_, event, slice) => {
        paste(event.clipboardData, slice);
        return true;
      },
      handleDrop: (_, event, slice, moved) => {
        const at = view.posAtCoords({ left: event.clientX, top: event.clientY });
        if (moved || !at) return false;
        const { tr } = view.state;
        view.dispatch(tr.setSelection(TextSelection.create(tr.doc, at.pos)));
        paste(event.dataTransfer, slice);
        return true;
      },
      handleDOMEvents: {
        keydown: (_, event) => pressKey(event),
        beforeinput: (_, event) => {
          if (!runEdit(event)) return false;
          event.preventDefault();
          return true;
        },
        blur: () => {
          dispatch({ kind: "blur", id });
          return false;
        },
      },
    },
  );
  const tools = atom(toolsFor(view));

  function apply(transaction: Transaction): void {
    view.updateState(view.state.apply(transaction));
    const next = toolsFor(view);
    if (!sameTools(tools.get(), next)) tools.set(next);
    const { doc, selection } = view.state;
    const caret = { kind: "range", start: selection.from, end: selection.to } as const;
    if (transaction.docChanged) dispatch({ kind: "type", id, ...textIn(doc.content), caret });
    else dispatch({ kind: "moveCaret", id, caret });
  }

  function show(shown: EntryEditorState): void {
    if (shown.mode !== "editing" || shown.id !== id) return;
    if (!holds(view, shown)) showText(view, shown);
  }

  function run(result: KeyResult): boolean {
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

  function runPress(press: KeyPress): boolean {
    const row = rowOf(id);
    return row !== null && run(commandFor(press, caretIn(view), row));
  }

  function toggle(style: TextStyle): void {
    view.dispatch(toggleStyle(view.state, style));
  }

  function runStyle(event: KeyboardEvent): boolean {
    const style = styleForPress(event);
    if (style) toggle(style);
    return style !== null;
  }

  /** Returning true keeps the press from ProseMirror. */
  function pressKey(event: KeyboardEvent): boolean {
    const press = isCoarsePointer() ? withoutTouchShift(event) : event;
    const taken = runPress(press) || runStyle(event);
    if (taken) {
      event.preventDefault();
      nativeKey = null;
      return true;
    }
    nativeKey = event.key;
    // ProseMirror blocks Return, or on iOS sends it again 200 ms later, so it never sees one.
    return event.key === "Enter";
  }

  /** Returning true keeps the edit from the browser. */
  function runEdit({ inputType }: InputEvent): boolean {
    const keyPressed = nativeKey;
    nativeKey = null;
    if (inputType === "historyUndo") dispatch({ kind: "undo" });
    if (inputType === "historyRedo") dispatch({ kind: "redo" });
    const style = styleForEdit(inputType);
    if (style) toggle(style);
    // The system's text menu offers styles the text can't hold, such as underline.
    if (/^(history|format)/.test(inputType)) return true;
    const key = keyForEdit(inputType);
    if (!key) return false;
    const isTouchEdit = keyPressed !== key;
    if (isTouchEdit && runPress(pressOf(key))) return true;
    if (key !== "Enter") return false;
    // The browser would insert an element, where a line break is a character of the text.
    view.dispatch(view.state.tr.insertText("\n").scrollIntoView());
    return true;
  }

  function paste(data: DataTransfer | null, slice: Slice): void {
    const pasted = data?.getData("text/plain") ?? "";
    // An image, say, has no text to put in place of what is selected.
    if (pasted === "") return;
    const plan = planPaste(caretIn(view), pasted, rowOf(id)?.nestRoom ?? 0);
    switch (plan.kind) {
      case "native":
        return insertText(view, pastedText(pasted, data, slice));
      case "insert":
        return insertText(view, plan);
      case "split": {
        const { keep, rows, caretOffset } = plan;
        dispatch({ kind: "split", id, keep, rows, caretOffset });
        return;
      }
      default:
        return absurd(plan);
    }
  }

  show(state.get());
  view.focus();
  const stopShowing = state.listen(show);
  let frame = 0;
  const stopAvoidingKeyboard = keyboardInsetPx.listen((insetPx) => {
    cancelAnimationFrame(frame);
    if (insetPx === 0) return;
    // A frame late, so the shrunken app is laid out before the scroll.
    frame = requestAnimationFrame(() => view.dispatch(view.state.tr.scrollIntoView()));
  });

  return {
    tools,
    toggleStyle: toggle,
    destroy: () => {
      stopShowing();
      stopAvoidingKeyboard();
      cancelAnimationFrame(frame);
      view.destroy();
    },
  };
}

/**
 * An iPhone's keyboard turns Shift on by itself at the start of a row, for
 * the capital it expects there, so its Return arrives as Shift+Return. A touch
 * keyboard offers no way to ask for a line break, so on a touch screen Shift
 * is dropped from Return; a keyboard attached to a tablet loses Shift+Return.
 */
function withoutTouchShift(event: KeyPress): KeyPress {
  if (event.key !== "Enter") return event;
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

/** The slice is read from the HTML, which often spaces the words unlike the plain text does. */
function pastedText(pasted: string, data: DataTransfer | null, slice: Slice): RichText {
  if (data?.getData("text/html")) return withLookOf(textIn(slice.content), pasted);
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

/** A `column` is never held: it is a place still to be found. */
function holds(view: EditorView, { caret, ...text }: Editing): boolean {
  const { doc, selection } = view.state;
  const isCaretThere =
    caret.kind === "range" && caret.start === selection.from && caret.end === selection.to;
  return isCaretThere && docOf(text).eq(doc);
}

function showText(view: EditorView, { caret, ...text }: Editing): void {
  const doc = docOf(text);
  if (!doc.eq(view.state.doc)) view.updateState(EditorState.create({ doc, plugins }));
  const { start, end } =
    caret.kind === "range"
      ? caret
      : { start: offsetAtColumn(view, caret.line, caret.leftPx), end: undefined };
  const { tr } = view.state;
  view.dispatch(tr.setSelection(TextSelection.create(tr.doc, start, end)).scrollIntoView());
}

function toolsFor(view: EditorView): TextTools {
  const { text, start, end } = caretIn(view);
  return { styles: activeStyles(view.state), linkURL: linkAround(text, start, end)?.url ?? null };
}

function sameTools(left: TextTools, right: TextTools): boolean {
  return left.linkURL === right.linkURL && left.styles.join() === right.styles.join();
}

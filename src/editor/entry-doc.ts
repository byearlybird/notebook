import { Schema } from "prosemirror-model";
import type { Fragment, Mark, Node } from "prosemirror-model";
import type { EditorState, Transaction } from "prosemirror-state";
import { piecesOf, richText, sliceText, TEXT_STYLES } from "../libs/entries/rich-text";
import type { Piece, RichText, TextStyle } from "../libs/entries/rich-text";

/**
 * The document is itself the entry's text, with no paragraph in it, so a position in the document
 * is an offset in the text. A line break is a "\n".
 */
const schema = new Schema({
  nodes: { doc: { content: "text*", whitespace: "pre" }, text: {} },
  marks: {
    bold: {
      parseDOM: [
        { tag: "strong" },
        // Google Docs wraps everything it copies in a <b> of normal weight.
        { tag: "b", getAttrs: (element) => (element.style.fontWeight === "normal" ? false : null) },
        {
          style: "font-weight",
          getAttrs: (weight) => (/^(bold|[6-9]00)$/.test(weight) ? null : false),
        },
      ],
      toDOM: () => ["strong", 0],
    },
    italic: {
      parseDOM: [{ tag: "em" }, { tag: "i" }, { style: "font-style=italic" }],
      toDOM: () => ["em", 0],
    },
    strikethrough: {
      parseDOM: [
        { tag: "s" },
        { tag: "del" },
        { tag: "strike" },
        { style: "text-decoration=line-through" },
        { style: "text-decoration-line=line-through" },
      ],
      toDOM: () => ["s", 0],
    },
  },
});

function marksOf(piece: Piece): Mark[] {
  return TEXT_STYLES.filter((style) => piece[style]).map((style) => schema.mark(style));
}

export function docOf(source: RichText): Node {
  return schema.node(
    "doc",
    null,
    piecesOf(source).map((piece) => schema.text(piece.text, marksOf(piece))),
  );
}

/** At any depth, as ProseMirror hands over what was pasted inside a document of its own. */
export function textIn(content: Fragment): RichText {
  const pieces: Piece[] = [];
  content.descendants((node) => {
    if (!node.isText) return;
    const styles = TEXT_STYLES.filter((style) => schema.marks[style].isInSet(node.marks));
    pieces.push({
      text: node.text ?? "",
      ...Object.fromEntries(styles.map((style) => [style, true])),
    });
  });
  return richText(pieces);
}

/** The styles all of the selected text has, or those the next character typed would take. */
export function activeStyles({ doc, selection, storedMarks }: EditorState): TextStyle[] {
  if (selection.empty) {
    const marks = storedMarks ?? selection.$from.marks();
    return TEXT_STYLES.filter((style) => schema.marks[style].isInSet(marks));
  }
  const selected = piecesOf(sliceText(textIn(doc.content), selection.from, selection.to));
  return TEXT_STYLES.filter((style) => selected.every((piece) => piece[style]));
}

export function toggleStyle(state: EditorState, style: TextStyle): Transaction {
  const { selection, tr } = state;
  const mark = schema.mark(style);
  const isActive = activeStyles(state).includes(style);
  if (selection.empty) return isActive ? tr.removeStoredMark(mark) : tr.addStoredMark(mark);
  return isActive
    ? tr.removeMark(selection.from, selection.to, mark)
    : tr.addMark(selection.from, selection.to, mark);
}

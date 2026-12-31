import { Schema } from "prosemirror-model";
import type { Node } from "prosemirror-model";

/**
 * The document is itself the entry's text, with no paragraph in it, so a position in the document
 * is an offset in the text. A line break is a "\n".
 */
const schema = new Schema({
  nodes: { doc: { content: "text*", whitespace: "pre" }, text: {} },
});

export function docOf(text: string): Node {
  return schema.node("doc", null, text === "" ? [] : [schema.text(text)]);
}

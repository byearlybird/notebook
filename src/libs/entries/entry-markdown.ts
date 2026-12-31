import type { Content } from "./entry-model";
import type { TaskStatus } from "./entry-schema";
import { linesOf } from "./rich-text";
import type { RichText } from "./rich-text";
import { toMarkdown } from "./text-markdown";

const INDENT = "  ";

const CHECKBOX: Record<TaskStatus, string> = {
  incomplete: "[ ] ",
  complete: "[x] ",
};

export type MarkdownTree = Content & { readonly children: readonly MarkdownTree[] };

/** Line by line, since formatting in Markdown ends with its line. */
export function textLines(source: RichText): string[] {
  return linesOf(source).map(toMarkdown);
}

export function entryLines(entry: Content, depth: number): string[] {
  const indent = INDENT.repeat(depth);
  const checkbox = entry.kind === "task" ? CHECKBOX[entry.status] : "";
  const [first = "", ...rest] = textLines(entry);
  return [
    `${indent}- ${checkbox}${first}`.trimEnd(),
    ...rest.map((line) => `${indent}${INDENT}${line}`.trimEnd()),
  ];
}

export function entryTreeLines(entry: MarkdownTree, depth = 0): string[] {
  return [
    ...entryLines(entry, depth),
    ...entry.children.flatMap((child) => entryTreeLines(child, depth + 1)),
  ];
}

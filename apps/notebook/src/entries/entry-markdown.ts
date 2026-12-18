import type { Content } from "./entry-model";
import type { TaskStatus } from "./entry-schema";

const INDENT = "  ";

const CHECKBOX: Record<TaskStatus, string> = {
  incomplete: "[ ] ",
  complete: "[x] ",
};

export type MarkdownTree = Content & { readonly children: readonly MarkdownTree[] };

/** A Markdown list item: tasks get a checkbox, and an entry's later lines continue the item. */
export function entryLines(entry: Content, depth: number): string[] {
  const indent = INDENT.repeat(depth);
  const checkbox = entry.kind === "task" ? CHECKBOX[entry.status] : "";
  const [first = "", ...rest] = entry.text.split("\n");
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

import type { Content } from "../entries/entry-model";
import type { EntryID, TaskStatus } from "../entries/entry-schema";

/** The parts of an entry tree that copying reads; an `EntryNode` is one. */
type CopiedEntry = Content & { children: readonly CopiedEntry[] };

/** A copied tree that also says which of its rows are selected and which folded. */
type SelectableEntry = Content & {
  id: EntryID;
  collapsed: boolean;
  children: readonly SelectableEntry[];
};

const INDENT = "  ";

/** A task's checkbox as Markdown writes it, which `planPaste` reads back. */
const CHECKBOX: Record<TaskStatus, string> = {
  incomplete: "[ ] ",
  complete: "[x] ",
  cancelled: "[-] ",
};

/**
 * One entry as a Markdown list item at depth. A line break inside an entry
 * continues its item, so a multi-line entry stays one item when pasted
 * elsewhere.
 */
function itemLines(entry: Content, depth: number): string[] {
  const indent = INDENT.repeat(depth);
  const checkbox = entry.kind === "task" ? CHECKBOX[entry.status] : "";
  const [first = "", ...rest] = entry.text.split("\n");
  return [
    `${indent}- ${checkbox}${first}`.trimEnd(),
    ...rest.map((line) => `${indent}${INDENT}${line}`.trimEnd()),
  ];
}

/**
 * What copying a row puts on the clipboard: its text alone, or, if it has
 * children, the whole tree as a Markdown list, nested by indentation, a task
 * with its checkbox.
 */
export function copiedText(entry: Content, children: readonly CopiedEntry[]): string {
  if (children.length === 0) return entry.text;
  const lines: string[] = [];
  const addItem = (item: CopiedEntry, depth: number) => {
    lines.push(...itemLines(item, depth));
    for (const child of item.children) addItem(child, depth + 1);
  };
  addItem({ ...entry, children }, 0);
  return lines.join("\n");
}

/**
 * What copying selected rows puts on the clipboard: a Markdown list of them in
 * the order they read, each indented by how far it sits below the shallowest.
 * A selected row that is folded brings the rows folded under it, which are its
 * own though they don't show. One row with nothing under it copies as its text.
 */
export function copiedRows(
  nodes: readonly SelectableEntry[],
  selected: ReadonlySet<EntryID>,
): string {
  const rows: { entry: Content; depth: number }[] = [];
  const visit = (node: SelectableEntry, depth: number, folded: boolean) => {
    const included = folded || selected.has(node.id);
    if (included) rows.push({ entry: node, depth });
    for (const child of node.children) visit(child, depth + 1, included && node.collapsed);
  };
  for (const node of nodes) visit(node, 0, false);

  const [only] = rows;
  if (!only) return "";
  if (rows.length === 1) return only.entry.text;
  const shallowest = Math.min(...rows.map((row) => row.depth));
  return rows.flatMap((row) => itemLines(row.entry, row.depth - shallowest)).join("\n");
}

/** Puts text on the clipboard and resolves to whether it got there. */
export function copyText(text: string): Promise<boolean> {
  return navigator.clipboard.writeText(text).then(
    () => true,
    (error: unknown) => {
      console.error("Failed to copy entry text", error);
      return false;
    },
  );
}

/**
 * Puts the row on the clipboard and resolves to whether it got there. A copy
 * that fails leaves the user with nothing to paste, so the button that shows a
 * check mark reads the result rather than assuming it.
 */
export function copyEntry(entry: Content, children: readonly CopiedEntry[]): Promise<boolean> {
  return copyText(copiedText(entry, children));
}

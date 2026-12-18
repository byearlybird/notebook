import { entryLines, entryTreeLines } from "../entries/entry-markdown";
import type { MarkdownTree } from "../entries/entry-markdown";
import type { Content } from "../entries/entry-model";
import type { EntryID } from "../entries/entry-schema";

type SelectableEntry = Content & {
  id: EntryID;
  collapsed: boolean;
  children: readonly SelectableEntry[];
};

export function copiedText(entry: Content, children: readonly MarkdownTree[]): string {
  if (children.length === 0) return entry.text;
  return entryTreeLines({ ...entry, children }).join("\n");
}

/** A folded row brings the rows under it, which are its own though they don't show. */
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
  return rows.flatMap((row) => entryLines(row.entry, row.depth - shallowest)).join("\n");
}

export function copyText(text: string): Promise<boolean> {
  return navigator.clipboard.writeText(text).then(
    () => true,
    (error: unknown) => {
      console.error("Failed to copy entry text", error);
      return false;
    },
  );
}

export function copyEntry(entry: Content, children: readonly MarkdownTree[]): Promise<boolean> {
  return copyText(copiedText(entry, children));
}

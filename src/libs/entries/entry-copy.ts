import { entryLines, entryTreeLines, textLines } from "./entry-markdown";
import type { MarkdownTree } from "./entry-markdown";
import type { Content } from "./entry-model";
import type { EntryID } from "./entry-schema";

type SelectableEntry = Content & { id: EntryID; children: readonly SelectableEntry[] };

export function copiedText(entry: Content, children: readonly MarkdownTree[]): string {
  if (children.length === 0) return textLines(entry).join("\n");
  return entryTreeLines({ ...entry, children }).join("\n");
}

export function copiedRows(
  nodes: readonly SelectableEntry[],
  selected: ReadonlySet<EntryID>,
): string {
  const rows: { entry: Content; depth: number }[] = [];
  const visit = (node: SelectableEntry, depth: number) => {
    if (selected.has(node.id)) rows.push({ entry: node, depth });
    for (const child of node.children) visit(child, depth + 1);
  };
  for (const node of nodes) visit(node, 0);

  const [only] = rows;
  if (!only) return "";
  if (rows.length === 1) return textLines(only.entry).join("\n");
  const shallowest = Math.min(...rows.map((row) => row.depth));
  return rows.flatMap((row) => entryLines(row.entry, row.depth - shallowest)).join("\n");
}

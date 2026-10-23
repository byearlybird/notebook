/** The parts of an entry tree that copying reads; an `EntryNode` is one. */
type CopiedEntry = { text: string; children: readonly CopiedEntry[] };

const INDENT = "  ";

/**
 * What copying a row puts on the clipboard: its text alone, or, if it has
 * children, the whole tree as a Markdown list, nested by indentation. A line
 * break inside an entry continues its list item, so a multi-line entry stays
 * one item when pasted elsewhere.
 */
export function copiedText(text: string, children: readonly CopiedEntry[]): string {
  if (children.length === 0) return text;
  const lines: string[] = [];
  const addItem = (item: CopiedEntry, depth: number) => {
    const indent = INDENT.repeat(depth);
    const [first = "", ...rest] = item.text.split("\n");
    lines.push(`${indent}- ${first}`.trimEnd());
    for (const line of rest) lines.push(`${indent}${INDENT}${line}`.trimEnd());
    for (const child of item.children) addItem(child, depth + 1);
  };
  addItem({ text, children }, 0);
  return lines.join("\n");
}

/**
 * Puts the row on the clipboard and resolves to whether it got there. A copy
 * that fails leaves the user with nothing to paste, so the button that shows a
 * check mark reads the result rather than assuming it.
 */
export function copyEntry(text: string, children: readonly CopiedEntry[]): Promise<boolean> {
  return navigator.clipboard.writeText(copiedText(text, children)).then(
    () => true,
    (error: unknown) => {
      console.error("Failed to copy entry text", error);
      return false;
    },
  );
}

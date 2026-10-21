/** A list marker a pasted line may lead with: a dash, star or bullet and the space after it. */
const BULLET_PREFIX = /^[-*•]\s+/;

export type PastePlan =
  | { kind: "native" }
  | { kind: "insert"; text: string; caretOffset: number }
  | { kind: "split"; keepText: string; partTexts: string[]; caretOffset: number };

/**
 * Text of more than one line is pasted as rows: its first line joins this row
 * at the caret, each later non-blank line becomes a row below, trimmed and
 * without a leading bullet, and the text after the caret moves to the end of
 * the last one, where the caret is left -- as a paste into a text editor would
 * read. A single line with a line break, as a copied line often carries, is
 * pasted as it is, without the break.
 */
export function planPaste(
  { text, start, end }: { text: string; start: number; end: number },
  pasted: string,
): PastePlan {
  if (!pasted.includes("\n")) return { kind: "native" };
  const before = text.slice(0, start);
  const after = text.slice(end);
  const lines = pasted.split(/\r?\n/).filter((line) => line.trim() !== "");
  const [first, ...rest] = lines;
  if (first === undefined) return { kind: "native" };
  const last = rest.at(-1);
  if (last === undefined) {
    const inserted = before + first;
    return { kind: "insert", text: inserted + after, caretOffset: inserted.length };
  }

  const asEntryText = (line: string) => line.trim().replace(BULLET_PREFIX, "");
  const lastText = asEntryText(last);
  return {
    kind: "split",
    keepText: before + asEntryText(first),
    partTexts: [...rest.slice(0, -1).map(asEntryText), lastText + after],
    caretOffset: lastText.length,
  };
}

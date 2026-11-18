import type { TaskStatus } from "../entries/entry-schema";

/**
 * A list marker a pasted line may lead with: a dash, star or bullet and the
 * space after it, then a task's checkbox if it has one. `[ ]` and `[]` are an
 * open task, `[x]` a completed one and `[-]` a cancelled one, as `copiedRows`
 * writes them.
 */
const LIST_ITEM = /^[-*•]\s+(?:\[([ xX-]?)\]\s+)?/;

/** A tab indents as far as this many spaces. */
const TAB_WIDTH = 4;

/**
 * A row a paste or a cut makes below the row it happened in.
 * `task` is the status its checkbox gave it, or null for a line without one,
 * which takes the kind of the row pasted into. `depth` counts levels below that
 * row's own: 0 files it as the row's sibling, and a deeper one under the
 * nearest row before it that is one level up, the row pasted into included.
 */
export type SplitRow = { text: string; task: TaskStatus | null; depth: number };

type PastePlan =
  | { kind: "native" }
  | { kind: "insert"; text: string; caretOffset: number }
  | {
      kind: "split";
      keepText: string;
      /** The status the first line's checkbox gives the row, when the row had no text of its own before it. */
      keepTask: TaskStatus | null;
      rows: SplitRow[];
      caretOffset: number;
    };

type PastedLine = {
  text: string;
  /** Null for a line that isn't a list item. */
  item: { task: TaskStatus | null } | null;
  indent: number;
};

function taskStatus(box: string | undefined): TaskStatus | null {
  if (box === undefined) return null;
  if (box === "x" || box === "X") return "complete";
  return box === "-" ? "cancelled" : "incomplete";
}

function indentOf(line: string): number {
  let width = 0;
  for (const character of line) {
    if (character === " ") width += 1;
    else if (character === "\t") width += TAB_WIDTH;
    else break;
  }
  return width;
}

function readLine(line: string): PastedLine {
  const trimmed = line.trim();
  const indent = indentOf(line);
  const marker = LIST_ITEM.exec(trimmed);
  if (!marker) return { text: trimmed, item: null, indent };
  return { text: trimmed.slice(marker[0].length), item: { task: taskStatus(marker[1]) }, indent };
}

/**
 * The first line's text with any lines continuing it, and the rows the other
 * lines make. A list item indented past the item before it nests under it, to
 * at most maxDepth levels below the row pasted into; a line that isn't a list
 * item never nests under another such line, since indented prose is not an
 * outline. An unmarked line indented under a list item continues that item, as
 * a multi-line entry is copied.
 */
function readRows(
  first: PastedLine,
  rest: PastedLine[],
  maxDepth: number,
): { firstText: string; rows: SplitRow[] } {
  const rows: SplitRow[] = [];
  let firstText = first.text;
  // The indent of the item at each depth on the way down to the latest one.
  let indents = [first.indent];
  // The list item an unmarked, deeper line would continue: a row, or the first line.
  let item: { row: SplitRow | null; indent: number } | null = first.item
    ? { row: null, indent: first.indent }
    : null;
  for (const line of rest) {
    if (!line.item && item && line.indent > item.indent) {
      if (item.row) item.row.text += `\n${line.text}`;
      else firstText += `\n${line.text}`;
      continue;
    }
    if (!line.item) {
      rows.push({ text: line.text, task: null, depth: 0 });
      indents = [line.indent];
      item = null;
      continue;
    }
    while (indents.length > 1 && line.indent <= indents.at(-1)!) indents.pop();
    if (line.indent > indents.at(-1)! && indents.length <= maxDepth) indents.push(line.indent);
    else indents[indents.length - 1] = line.indent;
    const row = { text: line.text, task: line.item.task, depth: indents.length - 1 };
    rows.push(row);
    item = { row, indent: line.indent };
  }
  return { firstText, rows };
}

/**
 * Text of more than one line is pasted as rows: its first line joins this row
 * at the caret, each later non-blank line becomes a row below, trimmed and
 * without its list marker, and the text after the caret moves to the end of
 * the last one, where the caret is left -- as a paste into a text editor would
 * read. A Markdown list keeps its nesting and its checkboxes, so a tree copied
 * from the notebook pastes back as it was. A single line with a line break, as
 * a copied line often carries, is pasted as it is, without the break.
 */
export function planPaste(
  { text, start, end }: { text: string; start: number; end: number },
  pasted: string,
  /** How many levels may nest under the row pasted into. */
  maxDepth: number,
): PastePlan {
  if (!pasted.includes("\n")) return { kind: "native" };
  const before = text.slice(0, start);
  const after = text.slice(end);
  const lines = pasted.split(/\r?\n/).filter((line) => line.trim() !== "");
  const [firstLine, ...restLines] = lines;
  if (firstLine === undefined) return { kind: "native" };
  if (restLines.length === 0) {
    const inserted = before + firstLine;
    return { kind: "insert", text: inserted + after, caretOffset: inserted.length };
  }

  const first = readLine(firstLine);
  const { firstText, rows } = readRows(first, restLines.map(readLine), maxDepth);
  const last = rows.at(-1);
  // Every later line continued the first, which leaves one row's worth of text.
  if (!last) {
    const inserted = before + firstText;
    return { kind: "insert", text: inserted + after, caretOffset: inserted.length };
  }
  const caretOffset = last.text.length;
  last.text += after;
  return {
    kind: "split",
    keepText: before + firstText,
    keepTask: before.trim() === "" ? (first.item?.task ?? null) : null,
    rows,
    caretOffset,
  };
}

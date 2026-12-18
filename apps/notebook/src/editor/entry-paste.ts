import type { TaskStatus } from "../entries/entry-schema";

const LIST_ITEM = /^[-*•]\s+(?:\[([ xX]?)\]\s+)?/;

const TAB_WIDTH = 4;

/**
 * `task` is null for a line without a checkbox, which takes the kind of the row pasted into.
 * `depth` 0 files it as that row's sibling.
 */
export type SplitRow = { text: string; task: TaskStatus | null; depth: number };

type PastePlan =
  | { kind: "native" }
  | { kind: "insert"; text: string; caretOffset: number }
  | {
      kind: "split";
      keepText: string;
      keepTask: TaskStatus | null;
      rows: SplitRow[];
      caretOffset: number;
    };

type PastedLine = {
  text: string;
  item: { task: TaskStatus | null } | null;
  indent: number;
};

function taskStatus(box: string | undefined): TaskStatus | null {
  if (box === undefined) return null;
  return box === "x" || box === "X" ? "complete" : "incomplete";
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
 * A line that isn't a list item never nests under another such line, since indented prose is not an
 * outline. Indented under a list item, it continues that item, as a multi-line entry is copied.
 */
function readRows(
  first: PastedLine,
  rest: PastedLine[],
  maxDepth: number,
): { firstText: string; rows: SplitRow[] } {
  const rows: SplitRow[] = [];
  let firstText = first.text;
  let indents = [first.indent];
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

export function planPaste(
  { text, start, end }: { text: string; start: number; end: number },
  pasted: string,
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

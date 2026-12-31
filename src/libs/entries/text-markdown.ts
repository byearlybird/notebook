import { joinText, piecesOf, richText, TEXT_STYLES } from "./rich-text";
import type { Piece, RichText, TextStyle } from "./rich-text";

const DELIMITERS: Record<TextStyle, string> = { bold: "**", italic: "*", strikethrough: "~~" };

function stylesOf(piece: Piece): TextStyle[] {
  return TEXT_STYLES.filter((style) => piece[style]);
}

type StyledRun = { text: string; styles: readonly TextStyle[] };

/** Markdown reads a delimiter only beside a word, so the blank space at a piece's edge steps out. */
function runsOf(source: RichText): StyledRun[] {
  const runs: StyledRun[] = [];
  for (const piece of piecesOf(source)) {
    const styles = stylesOf(piece);
    for (const text of piece.text.split(/^(\s+)|(\s+)$/)) {
      if (text) runs.push({ text, styles });
    }
  }
  return runs.map((run, index) => {
    if (run.text.trim() !== "") return run;
    const before = runs[index - 1]?.styles ?? [];
    const after = runs[index + 1]?.styles ?? [];
    return { ...run, styles: run.styles.filter((s) => before.includes(s) && after.includes(s)) };
  });
}

export function toMarkdown(source: RichText): string {
  let markdown = "";
  const open: TextStyle[] = [];
  const closeDownTo = (depth: number) => {
    for (const style of open.splice(depth).reverse()) markdown += DELIMITERS[style];
  };
  for (const { text, styles } of runsOf(source)) {
    const ended = open.findIndex((style) => !styles.includes(style));
    if (ended !== -1) closeDownTo(ended);
    for (const style of styles) {
      if (open.includes(style)) continue;
      open.push(style);
      markdown += DELIMITERS[style];
    }
    markdown += text;
  }
  closeDownTo(0);
  return markdown;
}

/** A lone `*` inside a word is more often a times sign, so there it stays as it is. */
const STYLED =
  /\*\*(?=\S)(?<bolded>.+?)(?<=\S)\*\*(?!\*)|~~(?=\S)(?<struck>.+?)(?<=\S)~~|(?<![\w*])\*(?=[^\s*])(?<slanted>.+?)(?<=\S)\*(?![\w*])/;

function withStyle(source: RichText, style: TextStyle): RichText {
  return richText(piecesOf(source).map((piece) => ({ ...piece, [style]: true })));
}

function styledIn({ bolded, struck, slanted = "" }: Record<string, string | undefined>): RichText {
  if (bolded !== undefined) return withStyle(readMarkdown(bolded), "bold");
  if (struck !== undefined) return withStyle(readMarkdown(struck), "strikethrough");
  return withStyle(readMarkdown(slanted), "italic");
}

/** Reads what `toMarkdown` writes in a line of pasted text. */
export function readMarkdown(line: string): RichText {
  const match = STYLED.exec(line);
  if (!match?.groups) return { text: line };
  const before = line.slice(0, match.index);
  const after = line.slice(match.index + match[0].length);
  return joinText({ text: before }, styledIn(match.groups), readMarkdown(after));
}

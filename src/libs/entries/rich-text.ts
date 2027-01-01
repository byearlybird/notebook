import * as z from "zod/mini";

export const TEXT_STYLES = ["bold", "italic", "strikethrough"] as const;
export type TextStyle = (typeof TEXT_STYLES)[number];

/** Loose, so a backup keeps what a newer app says about a piece. */
const PieceSchema = z.readonly(
  z.looseObject({
    text: z.string(),
    bold: z.optional(z.literal(true)),
    italic: z.optional(z.literal(true)),
    strikethrough: z.optional(z.literal(true)),
  }),
);
/** A stretch of text that looks the same throughout. */
export type Piece = z.infer<typeof PieceSchema>;

/** Pieces that can't be read are left out rather than refused, as the entry has its text without. */
export const PiecesSchema = z.catch(
  z.optional(z.nullable(z.readonly(z.array(PieceSchema)))),
  undefined,
);

/**
 * `text` is every word, and `pieces` how they look. Without pieces the text is plain, and pieces
 * that don't spell the text are out of date and count for nothing, so words are never lost to them.
 */
export type RichText = {
  readonly text: string;
  readonly pieces?: readonly Piece[] | null | undefined;
};

export const NO_TEXT: RichText = { text: "", pieces: undefined };

function spelled(pieces: readonly Piece[]): string {
  return pieces.map((piece) => piece.text).join("");
}

function looksSame(left: Piece, right: Piece): boolean {
  const { text: _, ...leftLook } = left;
  const { text: __, ...rightLook } = right;
  const looks = Object.entries({ ...leftLook, ...rightLook });
  return looks.every(([key]) => leftLook[key] === rightLook[key]);
}

export function piecesOf({ text, pieces }: RichText): readonly Piece[] {
  if (pieces && spelled(pieces) === text) return pieces;
  return text === "" ? [] : [{ text }];
}

/** Always names `pieces`, so spread over an entry it takes the formatting off too. */
export function richText(pieces: readonly Piece[]): RichText {
  const joined: Piece[] = [];
  for (const piece of pieces) {
    if (piece.text === "") continue;
    const last = joined.at(-1);
    if (last && looksSame(last, piece)) {
      joined[joined.length - 1] = { ...last, text: last.text + piece.text };
    } else {
      joined.push(piece);
    }
  }
  const isPlain = joined.every((piece) => looksSame(piece, { text: "" }));
  return { text: spelled(joined), pieces: isPlain ? undefined : joined };
}

export function sameText(left: RichText, right: RichText): boolean {
  const pieces = piecesOf(left);
  const others = piecesOf(right);
  return (
    pieces.length === others.length &&
    pieces.every((piece, index) => {
      const other = others[index];
      return other !== undefined && piece.text === other.text && looksSame(piece, other);
    })
  );
}

/** The text alone, of an entry or anything else that carries some. */
export function textOf(source: RichText): RichText {
  return richText(piecesOf(source));
}

export function joinText(...texts: readonly RichText[]): RichText {
  return richText(texts.flatMap(piecesOf));
}

export function sliceText(source: RichText, start: number, end = source.text.length): RichText {
  const sliced: Piece[] = [];
  let pieceStart = 0;
  for (const piece of piecesOf(source)) {
    const from = Math.max(start - pieceStart, 0);
    const to = Math.max(end - pieceStart, 0);
    sliced.push({ ...piece, text: piece.text.slice(from, to) });
    pieceStart += piece.text.length;
  }
  return richText(sliced);
}

/**
 * `text` with the look of `styled`, which may space the same words differently. Of other words it
 * stays plain.
 */
export function withLookOf(styled: RichText, text: string): RichText {
  const withoutSpace = (spaced: string) => spaced.replace(/\s/g, "");
  if (withoutSpace(styled.text) !== withoutSpace(text)) return { text };
  const looks = piecesOf(styled).flatMap((piece) =>
    piece.text.split("").map((character) => ({ ...piece, text: character })),
  );
  const isSpaceAt = (index: number) => /\s/.test(looks[index]?.text ?? "");
  const pieces: Piece[] = [];
  let next = 0;
  for (const character of text.split("")) {
    const isSpace = /\s/.test(character);
    while (!isSpace && isSpaceAt(next)) next += 1;
    // A space that `styled` has no match for looks like the character before it.
    const isExtraSpace = isSpace && !isSpaceAt(next);
    pieces.push({ ...looks[isExtraSpace ? next - 1 : next], text: character });
    if (!isExtraSpace) next += 1;
  }
  return richText(pieces);
}

/** Where two looks of the same words differ. */
export function restyledRange(before: RichText, after: RichText): { start: number; end: number } {
  const looksSameAt = (offset: number) =>
    sameText(sliceText(before, offset, offset + 1), sliceText(after, offset, offset + 1));
  let start = 0;
  let end = after.text.length;
  while (start < end && looksSameAt(start)) start += 1;
  while (end > start && looksSameAt(end - 1)) end -= 1;
  return { start, end };
}

export function linesOf(source: RichText): RichText[] {
  let start = 0;
  return source.text.split("\n").map((line) => {
    const from = start;
    start += line.length + 1;
    return sliceText(source, from, from + line.length);
  });
}

export function trimTextStart(source: RichText): RichText {
  return sliceText(source, source.text.length - source.text.trimStart().length);
}

export function trimTextEnd(source: RichText): RichText {
  return sliceText(source, 0, source.text.trimEnd().length);
}

export function trimText(source: RichText): RichText {
  return trimTextEnd(trimTextStart(source));
}

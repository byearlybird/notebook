export const TEXT_STYLES = ["bold", "italic", "strikethrough"] as const;
export type TextStyle = (typeof TEXT_STYLES)[number];

/** A stretch of text that looks the same throughout. */
export type Piece = { readonly text: string } & { readonly [Style in TextStyle]?: true };

/**
 * `text` is every word, and `pieces` how they look. Without pieces the text is plain, and pieces
 * that don't spell the text are out of date and count for nothing, so words are never lost to them.
 */
export type RichText = {
  readonly text: string;
  readonly pieces?: readonly Piece[] | undefined;
};

export const NO_TEXT: RichText = { text: "", pieces: undefined };

function spelled(pieces: readonly Piece[]): string {
  return pieces.map((piece) => piece.text).join("");
}

function looksSame(left: Piece, right: Piece): boolean {
  return TEXT_STYLES.every((style) => left[style] === right[style]);
}

export function piecesOf({ text, pieces }: RichText): readonly Piece[] {
  if (pieces && spelled(pieces) === text) return pieces;
  return text === "" ? [] : [{ text }];
}

/** Always names `pieces`, so spread over an entry it takes the old formatting off too. */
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

export function trimTextStart(source: RichText): RichText {
  return sliceText(source, source.text.length - source.text.trimStart().length);
}

export function trimTextEnd(source: RichText): RichText {
  return sliceText(source, 0, source.text.trimEnd().length);
}

export function trimText(source: RichText): RichText {
  return trimTextEnd(trimTextStart(source));
}

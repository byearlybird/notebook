import { Fragment } from "react";
import type { ReactNode } from "react";
import { findLinks } from "../libs/entries/entry-links";
import { piecesOf, sliceText } from "../libs/entries/rich-text";
import type { Piece, RichText } from "../libs/entries/rich-text";

/** Nested as the open row nests them (`entry-doc.ts`), so opening a row moves nothing. */
function styled({ text, bold, italic, strikethrough }: Piece): ReactNode {
  let node: ReactNode = text;
  if (strikethrough) node = <s>{node}</s>;
  if (italic) node = <em>{node}</em>;
  if (bold) node = <strong>{node}</strong>;
  return node;
}

function StyledText({ text }: { text: RichText }) {
  return piecesOf(text).map((piece, index) => <Fragment key={index}>{styled(piece)}</Fragment>);
}

/** The links are opened by the row, which has to tell a press on one from a drag that selects. */
export function EntryText({ text }: { text: RichText }) {
  const parts: ReactNode[] = [];
  let shownTo = 0;
  for (const { start, end, url } of findLinks(text.text)) {
    parts.push(
      <StyledText key={shownTo} text={sliceText(text, shownTo, start)} />,
      <a key={`link-${start}`} href={url} draggable={false} className="text-accent underline">
        <StyledText text={sliceText(text, start, end)} />
      </a>,
    );
    shownTo = end;
  }
  return [...parts, <StyledText key={shownTo} text={sliceText(text, shownTo)} />];
}

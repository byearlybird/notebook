import type { ReactNode } from "react";
import { findLinks } from "../libs/entries/entry-links";

/** The links are opened by the row, which has to tell a press on one from a drag that selects. */
export function EntryText({ text }: { text: string }) {
  const parts: ReactNode[] = [];
  let shownTo = 0;
  for (const { start, end, url } of findLinks(text)) {
    parts.push(
      text.slice(shownTo, start),
      <a key={start} href={url} draggable={false} className="text-accent underline">
        {text.slice(start, end)}
      </a>,
    );
    shownTo = end;
  }
  return [...parts, text.slice(shownTo)];
}

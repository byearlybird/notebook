export type TextLink = { start: number; end: number; url: string };

/** A bare name such as "notes.md" could be a file, so an address needs a scheme or "www.". */
const ADDRESS = /(?<![\w@./-])(?:https?:\/\/|www\.[^\s.]+\.)[^\s<>"]+/gi;

const CLOSING_BRACKETS: Record<string, string> = { ")": "(", "]": "[", "}": "{" };

function countOf(text: string, character: string): number {
  return text.split(character).length - 1;
}

/** Drops the punctuation of the sentence around it, but not a bracket the address itself opened. */
function withoutSentenceEnd(address: string): string {
  let end = address.length;
  for (; end > 0; end -= 1) {
    const last = address.charAt(end - 1);
    if (/[.,;:!?'*_~’”]/.test(last)) continue;
    const opening = CLOSING_BRACKETS[last];
    const kept = address.slice(0, end);
    const isUnopenedBracket = opening !== undefined && countOf(kept, last) > countOf(kept, opening);
    if (!isUnopenedBracket) break;
  }
  return address.slice(0, end);
}

export function linkAround(text: string, start: number, end: number): TextLink | null {
  return findLinks(text).find((link) => link.start <= start && end <= link.end) ?? null;
}

export function findLinks(text: string): TextLink[] {
  const links: TextLink[] = [];
  for (const match of text.matchAll(ADDRESS)) {
    const address = withoutSentenceEnd(match[0]);
    const url = /^www\./i.test(address) ? `https://${address}` : address;
    if (!URL.canParse(url)) continue;
    links.push({ start: match.index, end: match.index + address.length, url });
  }
  return links;
}

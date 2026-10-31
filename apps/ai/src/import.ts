import { Err, isRecord, Ok, parseString } from "@studio/utils";
import type { ParseError, Result } from "@studio/utils";

const MAX_URL_CHARS = 2048;

/** The page to fetch, from a request body `{ url }`: an absolute http or https URL. */
export function parseImportRequest(body: unknown): Result<URL, ParseError> {
  if (!isRecord(body)) return Err({ kind: "invalid", label: "request body" });
  const text = parseString(body.url, "url");
  if (!text.ok) return text;
  const url = text.value.length <= MAX_URL_CHARS ? URL.parse(text.value.trim()) : null;
  if (url === null || (url.protocol !== "https:" && url.protocol !== "http:")) {
    return Err({ kind: "invalid", label: "url" });
  }
  return Ok(url);
}

// A script element's text can't contain "</script>", so each block runs from
// its opening tag to the next closing one. Regexes rather than HTMLRewriter keep
// this pure, so the tests run it in Node. Every scan is bounded or runs once: the
// opening tag's attribute runs are capped, and the closing tag is found by a
// separate search that stops everything when it fails. One regex with a lazy
// body would rescan the rest of the page from every unclosed opening tag,
// quadratic in a page of them.
const JSON_LD_OPEN =
  /<script\b[^>]{0,500}?\btype\s*=\s*["']?application\/ld\+json["']?[^>]{0,500}>/gi;
const SCRIPT_CLOSE = /<\/script\s*>/gi;

/**
 * The JSON-LD blocks in a page's HTML, each parsed, in page order. A block
 * that isn't valid JSON is skipped: pages often carry broken ones for other
 * things, and the recipe may still be in another.
 */
export function jsonLdBlocks(html: string): unknown[] {
  const blocks: unknown[] = [];
  // Copies, since global regexes keep their position between calls.
  const open = new RegExp(JSON_LD_OPEN);
  const close = new RegExp(SCRIPT_CLOSE);
  while (open.exec(html)) {
    close.lastIndex = open.lastIndex;
    const end = close.exec(html);
    // No closing tag follows, so no later block can be whole either.
    if (!end) break;
    const text = html.slice(open.lastIndex, end.index);
    open.lastIndex = close.lastIndex;
    try {
      blocks.push(JSON.parse(text));
    } catch {
      // Skipped, as above
    }
  }
  return blocks;
}

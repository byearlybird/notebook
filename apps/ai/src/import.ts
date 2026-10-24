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

// A script element's text can't contain "</script>", so a lazy match up to it
// finds each block whole. A regex rather than HTMLRewriter keeps this pure, so
// the tests run it in Node. The attribute runs are bounded: unbounded, a page
// of unclosed "<script" tags would make each one rescan the rest of the page.
const JSON_LD_SCRIPT =
  /<script\b[^>]{0,500}?\btype\s*=\s*["']?application\/ld\+json["']?[^>]{0,500}>([\s\S]*?)<\/script\s*>/gi;

/**
 * The JSON-LD blocks in a page's HTML, each parsed, in page order. A block
 * that isn't valid JSON is skipped: pages often carry broken ones for other
 * things, and the recipe may still be in another.
 */
export function jsonLdBlocks(html: string): unknown[] {
  const blocks: unknown[] = [];
  for (const [, text = ""] of html.matchAll(JSON_LD_SCRIPT)) {
    try {
      blocks.push(JSON.parse(text));
    } catch {
      // Skipped, as above
    }
  }
  return blocks;
}

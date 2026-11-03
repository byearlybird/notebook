import { Err, isRecord, Ok, parseString } from "@studio/utils";
import type { ParseError, Result } from "@studio/utils";

const MAX_URL_CHARS = 2048;

/** The link a route fetches, from a request body `{ url }`: an absolute http or https URL. */
export function parseUrlRequest(body: unknown): Result<URL, ParseError> {
  if (!isRecord(body)) return Err({ kind: "invalid", label: "request body" });
  const text = parseString(body.url, "url");
  if (!text.ok) return text;
  const url = text.value.length <= MAX_URL_CHARS ? URL.parse(text.value.trim()) : null;
  if (url === null || (url.protocol !== "https:" && url.protocol !== "http:")) {
    return Err({ kind: "invalid", label: "url" });
  }
  return Ok(url);
}

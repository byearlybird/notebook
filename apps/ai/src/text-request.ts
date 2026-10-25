import { Err, isRecord, Ok, parseString } from "@studio/utils";
import type { ParseError, Result } from "@studio/utils";

/**
 * The text a route works on, trimmed, from a request body `{ text }`: refused
 * when blank or over `maxChars`, each route's cap on what one anonymous request
 * can cost, since nothing identifies a caller to meter.
 */
export function parseTextRequest(body: unknown, maxChars: number): Result<string, ParseError> {
  if (!isRecord(body)) return Err({ kind: "invalid", label: "request body" });
  const text = parseString(body.text, "text");
  if (!text.ok) return text;
  const trimmed = text.value.trim();
  if (trimmed.length === 0 || trimmed.length > maxChars) {
    return Err({ kind: "invalid", label: "text" });
  }
  return Ok(trimmed);
}

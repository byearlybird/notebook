import { Err, isRecord, Ok, parseString } from "@studio/utils";
import type { ParseError, Result } from "@studio/utils";

/**
 * The service's reply, `{ summary }`, as the summary's text. The model wrote
 * it, so this is where its output becomes trusted: a blank summary is refused
 * like a missing one, since there would be nothing to show.
 */
export function parseRecapResponse(value: unknown): Result<string, ParseError> {
  if (!isRecord(value)) return Err({ kind: "invalid", label: "recap response" });
  const summary = parseString(value.summary, "summary");
  if (!summary.ok) return summary;
  const trimmed = summary.value.trim();
  return trimmed === "" ? Err({ kind: "invalid", label: "summary" }) : Ok(trimmed);
}

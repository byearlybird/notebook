import { s } from "@byearlybird/starling-client";
import type { Infer } from "@byearlybird/starling-client";
import { Err, isRecord, Ok, parseID, parseString } from "@studio/utils";
import type { Branded, DayKey, ParseError, Result } from "@studio/utils";

/** A recap's ID, made by the device that wrote the recap. */
export type RecapID = Branded<string, "RecapID">;

const newRecapID = (): RecapID => crypto.randomUUID() as RecapID;

/**
 * The ai service's summary of one week, Monday to Sunday. Kept apart from
 * entries so it never shows in Tasks or Pinned and is never sent back in a
 * later recap of the same week. A week has one; two devices recapping it
 * before syncing leave two, and the newest shows.
 */
export const recapSchema = s.object({
  id: s.default(s.string<RecapID>(), newRecapID),
  /** The Monday the week begins. */
  weekStart: s.string<DayKey>(),
  summary: s.string(),
  /** When the summary was written, as an ISO timestamp. */
  generatedAt: s.default(s.string(), () => new Date().toISOString()),
  /** Folded to its header. Kept on the recap so it syncs, as an entry's fold does. */
  collapsed: s.default(s.boolean(), () => false),
});
export type Recap = Infer<typeof recapSchema>;

export function parseRecapID(value: unknown): Result<RecapID, ParseError> {
  return parseID<RecapID>(value, "recap ID");
}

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

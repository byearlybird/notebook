import { Err, isRecord, Ok, parseString } from "@studio/utils";
import type { Branded, ParseError, Result } from "@studio/utils";

/** A recap's ID, made by the device that wrote the recap. */
export type RecapID = Branded<string, "RecapID">;

/**
 * The ai service's summary of one week, Monday to Sunday. Kept apart from
 * entries so it never shows in Tasks or Pinned and is never sent back in a
 * later recap of the same week. A week has one; two devices recapping it
 * before syncing leave two, and the newest shows.
 */
export type Recap = {
  readonly id: RecapID;
  /** The Monday the week begins, as a `localDayKey`. */
  readonly weekStart: string;
  readonly summary: string;
  /** When the summary was written, as an ISO timestamp. */
  readonly generatedAt: string;
  /** Folded to its header. Kept on the recap so it syncs, as an entry's fold does. */
  readonly collapsed: boolean;
};

export const newRecapID = (): RecapID => crypto.randomUUID() as RecapID;

export function parseRecapID(value: unknown): Result<RecapID, ParseError> {
  return typeof value === "string" && value.length > 0 && value.length <= 128
    ? Ok(value as RecapID)
    : Err({ kind: "invalid", label: "recap ID" });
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

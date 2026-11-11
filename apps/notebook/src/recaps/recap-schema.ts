import { s } from "@byearlybird/starling-client";
import type { Infer } from "@byearlybird/starling-client";
import { parseID } from "@studio/utils";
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

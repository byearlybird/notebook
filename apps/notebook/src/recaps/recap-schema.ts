import { parseID } from "@studio/utils";
import type { Branded, DayKey, ParseError, Result } from "@studio/utils";

/** A recap's ID, made by the device that wrote the recap. */
export type RecapID = Branded<string, "RecapID">;

export const newRecapID = (): RecapID => crypto.randomUUID() as RecapID;

/**
 * The ai service's summary of one week, Monday to Sunday. Kept apart from
 * entries so it never shows in Tasks or Pinned and is never sent back in a
 * later recap of the same week. A week has one; two devices recapping it
 * before syncing leave two, and the newest shows.
 */
export type Recap = {
  id: RecapID;
  /** The Monday the week begins. */
  weekStart: DayKey;
  summary: string;
  /** When the summary was written, as an ISO timestamp. */
  generatedAt: string;
  /** Folded to its header. Kept on the recap so it syncs, as an entry's fold does. */
  collapsed: boolean;
};

export function parseRecapID(value: unknown): Result<RecapID, ParseError> {
  return parseID<RecapID>(value, "recap ID");
}

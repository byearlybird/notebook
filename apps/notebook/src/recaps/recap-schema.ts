import { parseID } from "@studio/utils";
import type { Branded, DayKey, ParseError, Result } from "@studio/utils";

export type RecapID = Branded<string, "RecapID">;

export const newRecapID = (): RecapID => crypto.randomUUID() as RecapID;

/**
 * Kept apart from entries so it never shows in Tasks or Pinned and is never sent back in a later
 * recap of the same week. Two devices recapping a week before syncing leave two recaps, and the
 * newest shows.
 */
export type Recap = {
  id: RecapID;
  weekStart: DayKey;
  summary: string;
  /** ISO timestamp. */
  generatedAt: string;
  collapsed: boolean;
};

export function parseRecapID(value: unknown): Result<RecapID, ParseError> {
  return parseID<RecapID>(value, "recap ID");
}

import type { DayKey } from "@studio/utils";

export type RecapID = string;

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

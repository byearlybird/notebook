import * as z from "zod/mini";
import { DayKeySchema } from "../../utils/date";
import { IDSchema } from "../../utils/id";
import type { Stored } from "../collections";

/**
 * Kept apart from entries so it never shows in Tasks or Pinned and is never sent back in a later
 * recap of the same week. Two devices recapping a week before syncing leave two recaps, and the
 * newest shows.
 */
export const RecapSchema = z.object({
  id: IDSchema,
  weekStart: DayKeySchema,
  summary: z.string(),
  /** ISO timestamp. */
  generatedAt: z.string(),
  collapsed: z.boolean(),
});
export type Recap = z.infer<typeof RecapSchema>;

export type RecapCollections = Stored<{ recaps: Recap }>;

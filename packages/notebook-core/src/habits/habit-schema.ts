import { s } from "@byearlybird/starling-client";
import type { Infer } from "@byearlybird/starling-client";
import { localDayKey, parseID } from "@studio/utils";
import type { Branded, DayKey, ParseError, Result } from "@studio/utils";

/** A habit's ID, made by the device that created the habit. */
export type HabitID = Branded<string, "HabitID">;

export const newHabitID = (): HabitID => crypto.randomUUID() as HabitID;

/** The icons a habit can wear, stored by name so the set can be drawn without loading every icon. */
export const HABIT_ICONS = [
  "book",
  "run",
  "walk",
  "workout",
  "water",
  "pill",
  "sleep",
  "meditate",
  "write",
  "music",
  "teeth",
  "plant",
] as const;

export type HabitIcon = (typeof HABIT_ICONS)[number];

/** What each icon is called to a screen reader in the icon picker. */
export const HABIT_ICON_LABEL = {
  book: "Book",
  run: "Run",
  walk: "Walk",
  workout: "Workout",
  water: "Water",
  pill: "Pill",
  sleep: "Sleep",
  meditate: "Meditate",
  write: "Write",
  music: "Music",
  teeth: "Teeth",
  plant: "Plant",
} as const satisfies Record<HabitIcon, string>;

/** How many habits can be shown at once; archived habits don't count. */
export const MAX_ACTIVE_HABITS = 3;

/** Something to do every day from the day it was created, until it is archived. */
export const habitSchema = s.object({
  id: s.default(s.string<HabitID>(), newHabitID),
  name: s.string(),
  icon: s.enum(HABIT_ICONS),
  /** Orders habits in the day header and the list. */
  createdAt: s.default(s.string(), () => new Date().toISOString()),
  /** The first day the habit shows. */
  createdOn: s.default(s.string<DayKey>(), () => localDayKey(new Date())),
  /** An archived habit shows only on the days it was done. */
  archived: s.default(s.boolean(), () => false),
});
export type Habit = Infer<typeof habitSchema>;

/**
 * A habit done on a day. A day is done while any row for it exists: two devices
 * marking the same day each add one, and undoing it deletes them all. Rows get
 * fresh IDs rather than a habit-and-day key because Starling never lets a
 * deleted ID be inserted again.
 */
export const habitCompletionSchema = s.object({
  id: s.default(s.string(), () => crypto.randomUUID()),
  habitId: s.string<HabitID>(),
  /** The day it was done. */
  date: s.string<DayKey>(),
});
export type HabitCompletion = Infer<typeof habitCompletionSchema>;

export function parseHabitID(value: unknown): Result<HabitID, ParseError> {
  return parseID<HabitID>(value, "habit ID");
}

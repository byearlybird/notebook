import { Err, Ok } from "@studio/utils";
import type { Branded, ParseError, Result } from "@studio/utils";

/** A habit's ID, made by the device that created the habit. */
export type HabitID = Branded<string, "HabitID">;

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
export type Habit = {
  readonly id: HabitID;
  readonly name: string;
  readonly icon: HabitIcon;
  /** Orders habits in the day header and the list. */
  readonly createdAt: string;
  /** The first day the habit shows, as a `localDayKey`. */
  readonly createdOn: string;
  /** An archived habit shows only on the days it was done. */
  readonly archived: boolean;
};

/**
 * A habit done on a day. A day is done while any row for it exists: two devices
 * marking the same day each add one, and undoing it deletes them all. Rows get
 * fresh IDs rather than a habit-and-day key because Starling never lets a
 * deleted ID be inserted again.
 */
export type HabitCompletion = {
  readonly id: string;
  readonly habitId: HabitID;
  /** The day it was done, as a `localDayKey`. */
  readonly date: string;
};

export const newHabitID = (): HabitID => crypto.randomUUID() as HabitID;

export function parseHabitID(value: unknown): Result<HabitID, ParseError> {
  return typeof value === "string" && value.length > 0 && value.length <= 128
    ? Ok(value as HabitID)
    : Err({ kind: "invalid", label: "habit ID" });
}

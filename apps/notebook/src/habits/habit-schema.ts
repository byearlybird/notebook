import { parseID } from "@studio/utils";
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

export const HABIT_ARCHIVE_REASONS = ["built", "dropped"] as const;

/**
 * Something to do every day while it is active. A name is one habit: adding
 * one by an archived habit's name restores that habit (`habitNameKey`).
 */
export type Habit = {
  id: HabitID;
  name: string;
  icon: HabitIcon;
  /** Orders habits in the day header and the list. */
  createdAt: string;
  /**
   * The day the habit last became active: created, or restored after being
   * archived. Days before it show only where the habit was done, so the time
   * it spent archived never reads as missed. Kept under its first name since
   * a renamed field would leave the rows already synced without it.
   */
  createdOn: DayKey;
  /** An archived habit shows only on the days it was done. */
  archived: boolean;
  /**
   * Set when a merge folded this habit into another by name. The row stays,
   * archived and hidden, so a day another device marks on it before the merge
   * reaches that device still finds the habit it became: a deleted row keeps
   * nothing to find it by. Optional, as rows from before it have none.
   */
  mergedInto?: HabitID;
  /**
   * Why it was last archived: called built, or dropped (`isBuilt`). Written by
   * every archive, since a patch can't clear a field and restoring leaves it;
   * it means nothing while the habit is active. Optional, as rows from before
   * it have none, and a version from before it archives without writing it.
   */
  archivedAs?: (typeof HABIT_ARCHIVE_REASONS)[number];
  /**
   * The day it was last archived as built. Restoring leaves it too, so it says
   * the habit is built only beside `archivedAs`. Optional, as rows from before
   * it have none.
   */
  builtOn?: DayKey;
};

/**
 * A habit done on a day. A day is done while any row for it exists: two devices
 * marking the same day each add one, and undoing it deletes them all. Rows get
 * fresh IDs rather than a habit-and-day key because StarlingDB never lets a
 * deleted ID be inserted again.
 */
export type HabitCompletion = { id: string; habitId: HabitID; date: DayKey };

/** What two names share when they are the same habit: "Exercise" and " exercise " are one. */
export function habitNameKey(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLocaleLowerCase();
}

export function parseHabitID(value: unknown): Result<HabitID, ParseError> {
  return parseID<HabitID>(value, "habit ID");
}

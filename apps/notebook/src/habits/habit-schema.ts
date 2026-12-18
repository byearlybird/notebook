import { parseID } from "@studio/utils";
import type { Branded, DayKey, ParseError, Result } from "@studio/utils";

export type HabitID = Branded<string, "HabitID">;

export const newHabitID = (): HabitID => crypto.randomUUID() as HabitID;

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

export type Habit = {
  id: HabitID;
  name: string;
  icon: HabitIcon;
  createdAt: string;
};

/**
 * Two devices marking the same day each add a row, so a day is done while any row for it exists.
 * Rows get fresh IDs rather than a habit-and-day key because StarlingDB never lets a deleted ID be
 * inserted again.
 */
export type HabitCompletion = { id: string; habitId: HabitID; date: DayKey };

export function parseHabitID(value: unknown): Result<HabitID, ParseError> {
  return parseID<HabitID>(value, "habit ID");
}

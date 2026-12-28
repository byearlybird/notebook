import * as z from "zod/mini";
import { DayKeySchema } from "../../utils/date";
import { IDSchema } from "../../utils/id";
import type { Stored } from "../collections";

export type HabitID = string;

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

export const HabitSchema = z.object({
  id: IDSchema,
  name: z.string(),
  icon: z.enum(HABIT_ICONS),
  createdAt: z.string(),
});
export type Habit = z.infer<typeof HabitSchema>;

/**
 * Two devices marking the same day each add a row, so a day is done while any row for it exists.
 * Rows get fresh IDs rather than a habit-and-day key because StarlingDB never lets a deleted ID be
 * inserted again.
 */
export const HabitCompletionSchema = z.object({
  id: z.string(),
  habitId: IDSchema,
  date: DayKeySchema,
});
export type HabitCompletion = z.infer<typeof HabitCompletionSchema>;

export type HabitCollections = Stored<{ habits: Habit; habitCompletions: HabitCompletion }>;

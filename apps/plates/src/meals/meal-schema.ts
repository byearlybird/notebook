import { s } from "@byearlybird/starling-client";
import type { Infer } from "@byearlybird/starling-client";
import { parseID } from "@studio/utils";
import type { Branded, ParseError, Result } from "@studio/utils";

/** A meal's ID, made by the device that logged it. */
type MealID = Branded<string, "MealID">;

const newMealID = (): MealID => crypto.randomUUID() as MealID;

function parseMealID(value: unknown): Result<MealID, ParseError> {
  return parseID<MealID>(value, "meal ID");
}

const eaten = {
  id: s.default(s.string<MealID>(), newMealID),
  name: s.string(),
  /** A level of the plate check (1–5) from `scales.ts` */
  health: s.number(),
  /** ISO timestamp */
  eatenAt: s.default(s.string(), () => new Date().toISOString()),
  /**
   * A key of `meal-icons.ts`, picked from the name by the ai Worker. Absent or
   * null while it waits for one: `use-meal-icons.ts` asks once online, and a
   * rename sets null to ask again, as a patch can't clear a field. Any
   * string, since a newer version may know more icons.
   */
  icon: s.optional(s.nullable(s.string())),
};

/**
 * Something eaten: a meal, or a snack. A meal also rates `fullness`, a step on
 * the Hunger-Satiety Scale (1–10); a snack doesn't, since it isn't meant to fill
 * you to the 6–7 a meal aims for. A meal's time defaults to when it was logged,
 * which is when it was eaten closely enough for a daily average; the sheet can
 * move it for a meal logged late.
 */
const mealSchema = s.union("kind", {
  meal: s.object({ ...eaten, fullness: s.number() }),
  snack: s.object(eaten),
});
type Meal = Infer<typeof mealSchema>;

export { mealSchema, parseMealID };
export type { Meal, MealID };

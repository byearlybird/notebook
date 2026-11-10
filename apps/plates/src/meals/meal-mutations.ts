import type { PlatesSpace } from "../db";
import type { MealIconKey } from "./meal-icons";
import type { MealID } from "./meal-schema";

/**
 * Without `eatenAt` (an ISO timestamp), a new meal's time is now and an edited
 * one's is kept. `icon` is the name's icon when already known, or null when
 * the name needs one picked; without it an edited meal's icon is kept.
 */
type MealRatings = (
  | { kind: "meal"; name: string; fullness: number; health: number }
  | { kind: "snack"; name: string; health: number }
) & { eatenAt?: string; icon?: MealIconKey | null };

function logMeal(space: PlatesSpace, meal: MealRatings) {
  return space.transaction((tx) => tx.insert("meals", meal));
}

/**
 * Writes only what's given. A meal turned into a snack keeps its old fullness
 * in storage, as a patch can't clear a field; nothing reads it, since a
 * snack's type has no fullness.
 */
function updateMeal(space: PlatesSpace, mealId: MealID, meal: MealRatings) {
  return space.transaction((tx) => tx.update("meals", mealId, meal));
}

function deleteMeal(space: PlatesSpace, mealId: MealID) {
  return space.transaction((tx) => tx.delete("meals", mealId));
}

export { deleteMeal, logMeal, updateMeal };
export type { MealRatings };

import { parseID } from "@studio/utils";
import type { Branded, ParseError, Result } from "@studio/utils";
import type { MealIconKey } from "./meal-icons";

type MealID = Branded<string, "MealID">;

function parseMealID(value: unknown): Result<MealID, ParseError> {
  return parseID<MealID>(value, "meal ID");
}

type Eaten = {
  name: string;
  health: number;
  /** ISO timestamp */
  eatenAt: string;
  /**
   * Null asks for one to be picked again, as an update can't clear a field. Any string, since a
   * newer version may know more icons.
   */
  icon?: string | null;
};

/**
 * Only a meal rates `fullness` (1–10): a snack isn't meant to fill you to the 6–7 a meal aims for.
 */
type StoredMeal = ({ kind: "meal"; fullness: number } & Eaten) | ({ kind: "snack" } & Eaten);

type Meal = StoredMeal & { id: MealID };

/**
 * Without `eatenAt`, a new meal's time is now and an edited one's is kept. Without `icon`, an
 * edited meal's is kept; null has one picked.
 */
type MealRatings = (
  | { kind: "meal"; name: string; fullness: number; health: number }
  | { kind: "snack"; name: string; health: number }
) & { eatenAt?: string; icon?: MealIconKey | null };

/** StarlingDB has no schemas: these types only say what Plates writes. */
type PlatesSchema = { meals: StoredMeal };

export { parseMealID };
export type { Meal, MealID, MealRatings, PlatesSchema, StoredMeal };

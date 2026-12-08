import { parseID } from "@studio/utils";
import type { Branded, ParseError, Result } from "@studio/utils";
import type { MealIconKey } from "./meal-icons";

/** A meal's ID, made by the device that logged it. */
type MealID = Branded<string, "MealID">;

function parseMealID(value: unknown): Result<MealID, ParseError> {
  return parseID<MealID>(value, "meal ID");
}

type Eaten = {
  name: string;
  /** A level of the plate check (1–5) from `scales.ts` */
  health: number;
  /** ISO timestamp */
  eatenAt: string;
  /**
   * A key of `meal-icons.ts`, picked from the name by the ai Worker. Absent or
   * null while it waits for one: `use-meal-icons.ts` asks once online, and a
   * rename sets null to ask again, as an update can't clear a field. Any
   * string, since a newer version may know more icons.
   */
  icon?: string | null;
};

/**
 * Something eaten, as the database holds it: a meal, or a snack. A meal also rates `fullness`, a
 * step on the Hunger-Satiety Scale (1–10); a snack doesn't, since it isn't meant to fill
 * you to the 6–7 a meal aims for. A meal's time is when it was logged,
 * which is when it was eaten closely enough for a daily average, unless the sheet
 * moved it for a meal logged late.
 */
type StoredMeal = ({ kind: "meal"; fullness: number } & Eaten) | ({ kind: "snack" } & Eaten);

/** A stored meal with its ID, as the app reads it. */
type Meal = StoredMeal & { id: MealID };

/**
 * What the sheet saves. Without `eatenAt`, a new meal's time is now and an edited
 * one's is kept. `icon` is the name's icon when already known, or null when
 * the name needs one picked; without it an edited meal's icon is kept.
 */
type MealRatings = (
  | { kind: "meal"; name: string; fullness: number; health: number }
  | { kind: "snack"; name: string; health: number }
) & { eatenAt?: string; icon?: MealIconKey | null };

/** The database's collections. StarlingDB has no schemas: these types say what Plates writes. */
type PlatesSchema = { meals: StoredMeal };

export { parseMealID };
export type { Meal, MealID, MealRatings, PlatesSchema, StoredMeal };

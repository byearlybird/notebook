import {
  collection,
  openStarling,
  type,
  type Space,
  type Starling,
} from "@byearlybird/starling-client";
import type { AppIdentity } from "@studio/app";
import { upgradeRecipe, type Recipe } from "./recipes/recipe.ts";

/**
 * The app's collections. Recipes are stored whole, keyed by their
 * client-generated id; the list sorts and searches in memory, so there are no
 * indexes to keep.
 */
export const collections = {
  recipes: collection({ schema: type<Recipe>(), key: "id", upgrade: upgradeRecipe }),
};

export type MealsSpace = Space<typeof collections>;
export type MealsStarling = Starling<typeof collections>;

export const MEALS_APP: AppIdentity = { name: "Meals", data: "recipes" };

/** Opens the recipes on this device, which sync once the user signs in and unlocks them. */
export function openMeals(): Promise<MealsStarling> {
  return openStarling({ name: "meals", collections });
}

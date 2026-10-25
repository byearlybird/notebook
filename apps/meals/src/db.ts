import { collection, openClient, type } from "@byearlybird/starling-client";
import type { Space, Client } from "@byearlybird/starling-client";
import type { AppIdentity } from "@studio/app";
import { upgradeRecipe } from "./recipes/recipe";
import type { Recipe } from "./recipes/recipe";

/**
 * The app's collections. Recipes are stored whole, keyed by their
 * client-generated id; the list sorts and searches in memory, so there are no
 * indexes to keep.
 */
export const collections = {
  recipes: collection({ schema: type<Recipe>(), key: "id", upgrade: upgradeRecipe }),
};

export type MealsSpace = Space<typeof collections>;
export type MealsClient = Client<typeof collections>;

export const MEALS_APP: AppIdentity = { name: "Meals", data: "recipes" };

/** Opens the recipes on this device, which sync once the user signs in and unlocks them. */
export function openMeals(): Promise<MealsClient> {
  return openClient({ name: "meals", collections, syncFiles: true });
}

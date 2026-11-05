import { collection, openClient, sqliteStorage } from "@byearlybird/starling-client";
import type { Space, Client } from "@byearlybird/starling-client";
import type { AppIdentity } from "@studio/app";
import { recipeSchema } from "./recipes/recipe";

/**
 * The app's collections. Recipes are stored whole, keyed by their
 * client-generated id; the list sorts and searches in memory.
 */
export const collections = {
  recipes: collection({ schema: recipeSchema, key: "id" }),
};

export type MealsSpace = Space<typeof collections>;
export type MealsClient = Client<typeof collections>;

export const MEALS_APP: AppIdentity = { name: "Meals", data: "recipes" };

/** Opens the recipes on this device, which sync once the user signs in and unlocks them. */
export function openMeals(): Promise<MealsClient> {
  // A new file since sync moved to the record store, so devices start empty; the log-era
  // `meals.sqlite3` is left as it was (docs/decisions/record-store.md).
  return openClient({
    name: "meals",
    collections,
    storage: sqliteStorage({ name: "meals-records" }),
  });
}

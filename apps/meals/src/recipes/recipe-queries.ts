import { useStarling } from "@byearlybird/starling-react";
import { useLiveQuery } from "@studio/app";
import type { MealsSpace, MealsStarling } from "../db.ts";
import type { Recipe, RecipeID } from "./recipe.ts";

/** The app's data, from the StarlingProvider that main.tsx opens. */
export function useMealsSpace(): MealsSpace {
  return useStarling<MealsStarling>().space;
}

/** Every recipe, by title, kept current; undefined while it loads. */
export function useRecipes(): Recipe[] | undefined {
  return useLiveQuery(
    useMealsSpace(),
    async (tx) => {
      const { data } = await tx.query("recipes");
      return data.sort((left, right) => left.title.localeCompare(right.title));
    },
    [],
  );
}

/**
 * One recipe, kept current; undefined while it loads, and null once it is gone,
 * such as after a delete on another device.
 */
export function useRecipe(id: RecipeID): Recipe | null | undefined {
  return useLiveQuery(useMealsSpace(), async (tx) => (await tx.get("recipes", id)) ?? null, [id]);
}

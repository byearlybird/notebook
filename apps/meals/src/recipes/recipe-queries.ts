import { useQuery, useStarling, type QueryState } from "@byearlybird/starling-react";
import { useEffect } from "react";
import type { MealsSpace, MealsStarling } from "../db.ts";
import type { Recipe, RecipeID } from "./recipe.ts";

/** The app's data, from the StarlingProvider that main.tsx opens. */
export function useMealsSpace(): MealsSpace {
  return useStarling<MealsStarling>().space;
}

/** Every recipe, by title, kept current. */
export function useRecipes(): QueryState<Recipe[]> {
  const space = useMealsSpace();
  const query = useQuery(
    space,
    async (tx) => {
      const { data } = await tx.query("recipes");
      return data.sort((left, right) => left.title.localeCompare(right.title));
    },
    [space],
  );
  useLoggedError(query, "Failed to read recipes");
  return query;
}

/** One recipe, kept current; null once it is gone, such as after a delete on another device. */
export function useRecipe(id: RecipeID): QueryState<Recipe | null> {
  const space = useMealsSpace();
  const query = useQuery(space, async (tx) => (await tx.get("recipes", id)) ?? null, [space, id]);
  useLoggedError(query, "Failed to read a recipe");
  return query;
}

function useLoggedError(query: QueryState<unknown>, message: string) {
  const error = query.kind === "error" ? query.error : undefined;
  useEffect(() => {
    if (error !== undefined) console.error(message, error);
  }, [error, message]);
}

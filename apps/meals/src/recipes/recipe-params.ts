import { orThrow } from "@studio/utils";
import { parseRecipeID } from "./recipe";
import type { RecipeID } from "./recipe";

/** The `params` option of every route under `recipes/$recipeId`. */
export const recipeParams = {
  parse: ({ recipeId }: { recipeId: string }): { recipeId: RecipeID } => ({
    recipeId: orThrow(parseRecipeID(recipeId), "Recipe link"),
  }),
  stringify: ({ recipeId }: { recipeId: RecipeID }) => ({ recipeId }),
};

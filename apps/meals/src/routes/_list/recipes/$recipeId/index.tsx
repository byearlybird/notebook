import { createFileRoute } from "@tanstack/react-router";
import { recipeParams } from "../../../../recipes/recipe-params.ts";
import { RecipePage } from "../../../../recipes/recipe-page.tsx";

export const Route = createFileRoute("/_list/recipes/$recipeId/")({
  params: recipeParams,
  component: RecipeRoute,
});

function RecipeRoute() {
  const { recipeId } = Route.useParams();
  // On desktop one recipe replaces another in place; start each from a clean slate
  return <RecipePage key={recipeId} recipeId={recipeId} />;
}

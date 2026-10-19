import { createFileRoute } from "@tanstack/react-router";
import { RecipeEditorPage } from "../../../../recipes/recipe-editor-page.tsx";
import { recipeParams } from "../../../../recipes/recipe-params.ts";

export const Route = createFileRoute("/_list/recipes/$recipeId/edit")({
  params: recipeParams,
  component: EditRoute,
});

function EditRoute() {
  const { recipeId } = Route.useParams();
  return <RecipeEditorPage key={recipeId} recipeId={recipeId} />;
}

import { createFileRoute } from "@tanstack/react-router";
import { CookPage } from "../../../cooking/cook-page.tsx";
import { recipeParams } from "../../../recipes/recipe-params.ts";

/** Full screen: outside the list's layout, so nothing sits beside it on desktop either. */
export const Route = createFileRoute("/recipes/$recipeId/cook")({
  params: recipeParams,
  component: CookRoute,
});

function CookRoute() {
  const { recipeId } = Route.useParams();
  return <CookPage key={recipeId} recipeId={recipeId} />;
}

import {
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  useMatch,
} from "@tanstack/react-router";
import { orThrow } from "@studio/utils";
import { WelcomeDialog } from "./account/account-panel.tsx";
import { CookPage } from "./cooking/cook-page.tsx";
import { NotFound } from "./page/not-found.tsx";
import { Page } from "./page/page.tsx";
import { SplitView } from "./page/split-view.tsx";
import { RecipeEditorPage } from "./recipes/recipe-editor-page.tsx";
import { RecipeList } from "./recipes/recipe-list.tsx";
import { RecipePage } from "./recipes/recipe-page.tsx";
import { parseRecipeID, type RecipeID } from "./recipes/recipe.ts";
import { UpdatePrompt } from "./update-prompt.tsx";

/*
 * Routes are declared here rather than generated from files: there are four
 * screens. History mirrors the screen hierarchy, so iOS's edge swipe and the
 * back buttons agree: list → recipe → edit or cook.
 */

const rootRoute = createRootRoute({
  component: () => (
    <>
      <Outlet />
      <WelcomeDialog />
      <UpdatePrompt />
    </>
  ),
});

/** The list, beside whatever is opened from it; phones show one or the other. */
const listRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: "list",
  component: function ListLayout() {
    const atList = useMatch({ from: indexRoute.id, shouldThrow: false }) !== undefined;
    return (
      <SplitView listLabel="Recipes" list={<RecipeList />} detailOpen={!atList}>
        <Outlet />
      </SplitView>
    );
  },
});

const indexRoute = createRoute({
  getParentRoute: () => listRoute,
  path: "/",
  // Beside the list on desktop; phones show the list alone instead
  component: () => (
    <Page className="justify-center text-center">
      <div className="flex flex-col gap-1">
        <p className="font-display text-subhead">No recipe open.</p>
        <p className="text-text-muted">Pick one from the list, or add one with the plus button.</p>
      </div>
    </Page>
  ),
});

const recipeParams = {
  parse: ({ recipeId }: { recipeId: string }): { recipeId: RecipeID } => ({
    recipeId: orThrow(parseRecipeID(recipeId), "Recipe link"),
  }),
  stringify: ({ recipeId }: { recipeId: RecipeID }) => ({ recipeId }),
};

const recipeRoute = createRoute({
  getParentRoute: () => listRoute,
  path: "recipes/$recipeId",
  params: recipeParams,
  component: function RecipeRoute() {
    const { recipeId } = recipeRoute.useParams();
    // On desktop one recipe replaces another in place; start each from a clean slate
    return <RecipePage key={recipeId} recipeId={recipeId} />;
  },
});

const editRoute = createRoute({
  getParentRoute: () => listRoute,
  path: "recipes/$recipeId/edit",
  params: recipeParams,
  component: function EditRoute() {
    const { recipeId } = editRoute.useParams();
    return <RecipeEditorPage key={recipeId} recipeId={recipeId} />;
  },
});

/** Full screen: outside the list's layout, so nothing sits beside it on desktop either. */
const cookRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "recipes/$recipeId/cook",
  params: recipeParams,
  component: function CookRoute() {
    const { recipeId } = cookRoute.useParams();
    return <CookPage key={recipeId} recipeId={recipeId} />;
  },
});

const routeTree = rootRoute.addChildren([
  listRoute.addChildren([indexRoute, recipeRoute, editRoute]),
  cookRoute,
]);

export const router = createRouter({ routeTree, defaultNotFoundComponent: NotFound });

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

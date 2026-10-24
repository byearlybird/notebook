import { createFileRoute, Outlet, useMatch } from "@tanstack/react-router";
import { SplitView } from "../../page/split-view";
import { RecipeList } from "../../recipes/recipe-list";

export const Route = createFileRoute("/_list")({
  component: ListLayout,
});

/** The list, beside whatever is opened from it; phones show one or the other. */
function ListLayout() {
  const atList = useMatch({ from: "/_list/", shouldThrow: false }) !== undefined;
  return (
    <SplitView listLabel="Recipes" list={<RecipeList />} detailOpen={!atList}>
      <Outlet />
    </SplitView>
  );
}

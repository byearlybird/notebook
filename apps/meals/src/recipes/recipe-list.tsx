import type { QueryState } from "@byearlybird/starling-react";
import { CookingPotIcon, GearIcon, MagnifyingGlassIcon, PlusIcon } from "@phosphor-icons/react";
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Drawer,
  DrawerPopup,
  DrawerTitle,
  Input,
  InputGroup,
  InputIcon,
} from "@studio/ui";
import { absurd } from "@studio/utils";
import { Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { AccountPanel } from "../account/account-panel.tsx";
import { PageHeader } from "../page/page-header.tsx";
import { Page } from "../page/page.tsx";
import { NewRecipeDialog } from "./new-recipe-dialog.tsx";
import { RecipePhoto } from "./recipe-photo.tsx";
import { useMealsSpace, useRecipes } from "./recipe-queries.ts";
import { displayTitle, matchesSearch, newRecipe, type Recipe } from "./recipe.ts";

type OpenDialog = "none" | "new-recipe" | "settings";

/**
 * Every recipe, searchable. On desktop it is the column beside the open recipe,
 * with the account panel at its foot; on phones it is in the Settings sheet.
 */
export function RecipeList() {
  const space = useMealsSpace();
  const navigate = useNavigate();
  const recipes = useRecipes();
  const [search, setSearch] = useState("");
  const [openDialog, setOpenDialog] = useState<OpenDialog>("none");

  async function create(title: string) {
    const recipe = newRecipe(title);
    await space.insert("recipes", recipe);
    // Through the recipe, so Done on the edit screen lands on it
    await navigate({ to: "/recipes/$recipeId", params: { recipeId: recipe.id } });
    await navigate({ to: "/recipes/$recipeId/edit", params: { recipeId: recipe.id } });
  }

  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1">
        <Page>
          <PageHeader
            title="Meals"
            actions={
              <>
                <Button
                  intent="ghost"
                  size="icon"
                  className="lg:hidden"
                  aria-label="Settings"
                  aria-haspopup="dialog"
                  onClick={() => setOpenDialog("settings")}
                >
                  <GearIcon aria-hidden="true" />
                </Button>
                <Button
                  intent="ghost"
                  size="icon"
                  aria-label="New recipe"
                  aria-haspopup="dialog"
                  onClick={() => setOpenDialog("new-recipe")}
                >
                  <PlusIcon />
                </Button>
              </>
            }
          >
            <InputGroup>
              <InputIcon>
                <MagnifyingGlassIcon />
              </InputIcon>
              <Input
                type="search"
                aria-label="Search recipes"
                placeholder="Search recipes"
                value={search}
                onChange={(event) => setSearch(event.currentTarget.value)}
              />
            </InputGroup>
          </PageHeader>
          <RecipeCards recipes={recipes} search={search} />
        </Page>
      </div>

      <div className="border-t border-border px-6 pt-4 pb-6 max-lg:hidden">
        <AccountPanel />
      </div>

      <Drawer
        side="bottom"
        open={openDialog === "settings"}
        onOpenChange={(open) => setOpenDialog(open ? "settings" : "none")}
      >
        <DrawerPopup className="pb-[calc(var(--safe-bottom)+2rem)]">
          <DrawerTitle>Settings</DrawerTitle>
          <div className="flex flex-col gap-2">
            <h3 className="text-caption font-medium text-text-muted">Account</h3>
            <AccountPanel />
          </div>
        </DrawerPopup>
      </Drawer>
      <NewRecipeDialog
        open={openDialog === "new-recipe"}
        onOpenChange={(open) => setOpenDialog(open ? "new-recipe" : "none")}
        onCreate={(title) => void create(title)}
      />
    </div>
  );
}

function RecipeCards({ recipes, search }: { recipes: QueryState<Recipe[]>; search: string }) {
  switch (recipes.kind) {
    case "loading":
      return null;
    case "error":
      return (
        <p role="alert" className="text-danger">
          Couldn't read your recipes. Reload to try again.
        </p>
      );
    case "ready": {
      if (recipes.data.length === 0) {
        return <Message title="No recipes yet." detail="Tap the plus button to add one." />;
      }
      const matches = recipes.data.filter((recipe) => matchesSearch(recipe, search));
      if (matches.length === 0) {
        return (
          <Message
            title="No matches."
            detail="Search looks in titles, descriptions and ingredients."
          />
        );
      }
      return (
        <ul className="flex flex-col gap-4">
          {matches.map((recipe) => (
            <li key={recipe.id}>
              <RecipeCard recipe={recipe} />
            </li>
          ))}
        </ul>
      );
    }
    default:
      return absurd(recipes);
  }
}

/**
 * A recipe's photo on its left, and its title over the first two lines of its
 * description. Every card is the same size whatever it holds: the height fits a
 * title line and two description lines at the touch-screen text size, the title
 * clips to one line, and a recipe without a photo gets a placeholder.
 */
function RecipeCard({ recipe }: { recipe: Recipe }) {
  return (
    <Card
      interaction="pressable"
      render={<Link to="/recipes/$recipeId" params={{ recipeId: recipe.id }} />}
    >
      <div className="flex h-28">
        <div className="w-28 shrink-0 bg-surface-hover">
          {recipe.photo ? (
            <RecipePhoto photo={recipe.photo} />
          ) : (
            <div className="flex size-full items-center justify-center text-text-disabled">
              <CookingPotIcon aria-hidden="true" className="size-8" />
            </div>
          )}
        </div>
        <div className="flex min-w-0 flex-1 flex-col justify-center gap-1 px-5">
          <CardTitle className="truncate">{displayTitle(recipe)}</CardTitle>
          {recipe.description && (
            // Clipped by CSS rather than cut in code, so it fills two lines at any width
            <p className="line-clamp-2 text-text-muted">{recipe.description}</p>
          )}
        </div>
      </div>
    </Card>
  );
}

function Message({ title, detail }: { title: string; detail: string }) {
  return (
    <Card className="text-center">
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent>{detail}</CardContent>
    </Card>
  );
}

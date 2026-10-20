import {
  ClipboardTextIcon,
  CookingPotIcon,
  GearIcon,
  MagnifyingGlassIcon,
  PlusIcon,
  TagIcon,
} from "@phosphor-icons/react";
import {
  Button,
  Drawer,
  DrawerPopup,
  DrawerTitle,
  EmptyState,
  Input,
  InputGroup,
  InputIcon,
  ListRow,
} from "@studio/ui";
import { AccountPanel } from "@studio/app";
import { Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { MEALS_APP } from "../db.ts";
import { PageHeader } from "../page/page-header.tsx";
import { Page } from "../page/page.tsx";
import { ImportRecipeDialog } from "./import-recipe-dialog.tsx";
import { NewRecipeDialog } from "./new-recipe-dialog.tsx";
import { RecipePhoto } from "./recipe-photo.tsx";
import { useMealsSpace, useRecipes } from "./recipe-queries.ts";
import {
  displayTitle,
  matchesSearch,
  newRecipe,
  type Recipe,
  type RecipeContent,
} from "./recipe.ts";

type OpenDialog = "none" | "new-recipe" | "import-recipe" | "settings";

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

  async function importRecipe(content: RecipeContent) {
    const recipe = { ...newRecipe(content.title), ...content };
    await space.insert("recipes", recipe);
    await navigate({ to: "/recipes/$recipeId", params: { recipeId: recipe.id } });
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
                  aria-label="Import recipe"
                  aria-haspopup="dialog"
                  onClick={() => setOpenDialog("import-recipe")}
                >
                  <ClipboardTextIcon />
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
          <RecipeRows recipes={recipes} search={search} />
        </Page>
      </div>

      <div className="border-t border-border px-6 pt-4 pb-6 max-lg:hidden">
        <AccountPanel app={MEALS_APP} />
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
            <AccountPanel app={MEALS_APP} />
          </div>
        </DrawerPopup>
      </Drawer>
      <NewRecipeDialog
        open={openDialog === "new-recipe"}
        onOpenChange={(open) => setOpenDialog(open ? "new-recipe" : "none")}
        onCreate={(title) => void create(title)}
      />
      <ImportRecipeDialog
        open={openDialog === "import-recipe"}
        onOpenChange={(open) => setOpenDialog(open ? "import-recipe" : "none")}
        onImport={(content) => void importRecipe(content)}
      />
    </div>
  );
}

function RecipeRows({ recipes, search }: { recipes: Recipe[] | undefined; search: string }) {
  if (recipes === undefined) return null;
  if (recipes.length === 0) {
    return (
      <EmptyState
        icon={CookingPotIcon}
        title="No recipes yet."
        detail="Tap the plus button to add one."
      />
    );
  }
  const matches = recipes.filter((recipe) => matchesSearch(recipe, search));
  if (matches.length === 0) {
    return (
      <EmptyState
        icon={MagnifyingGlassIcon}
        title="No matches."
        detail="Search looks in titles, descriptions, ingredients and tags."
      />
    );
  }
  return (
    <ul className="flex flex-col">
      {matches.map((recipe) => (
        <li key={recipe.id}>
          <RecipeRow recipe={recipe} />
        </li>
      ))}
    </ul>
  );
}

/** A recipe's photo, a rounded square, beside its title, a line of its tags and the start of its description */
function RecipeRow({ recipe }: { recipe: Recipe }) {
  return (
    <ListRow
      render={<Link to="/recipes/$recipeId" params={{ recipeId: recipe.id }} />}
      leading={
        <div className="my-3 size-24 overflow-hidden rounded-content bg-surface-hover">
          {recipe.photo ? (
            <RecipePhoto photo={recipe.photo} />
          ) : (
            <div className="flex size-full items-center justify-center text-text-disabled">
              <CookingPotIcon aria-hidden="true" className="size-8" />
            </div>
          )}
        </div>
      }
      title={displayTitle(recipe)}
      meta={recipe.tags.length > 0 ? <RowTags tags={recipe.tags} /> : undefined}
      detail={recipe.description || undefined}
      detailLines={2}
    />
  );
}

const ROW_TAG_COUNT = 2;

/**
 * The first couple of tags and a count of the rest, on one line: long tags
 * truncate rather than pushing the count out of sight.
 */
function RowTags({ tags }: { tags: readonly string[] }) {
  const moreCount = tags.length - ROW_TAG_COUNT;
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <TagIcon aria-hidden="true" className="size-4 shrink-0 text-text-muted" />
      <span className="sr-only">Tags:</span>
      <span className="truncate">{tags.slice(0, ROW_TAG_COUNT).join(", ")}</span>
      {moreCount > 0 && <span className="shrink-0 text-text-muted">+{moreCount}</span>}
    </span>
  );
}

import {
  CookingPotIcon,
  DotsThreeVerticalIcon,
  NotepadIcon,
  PencilSimpleIcon,
  TrashIcon,
} from "@phosphor-icons/react";
import {
  Badge,
  Button,
  Dialog,
  DialogClose,
  DialogDescription,
  DialogPopup,
  DialogTitle,
  EmptyState,
  Menu,
  MenuItem,
  MenuPopup,
  MenuTrigger,
} from "@studio/ui";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import {
  clearCookingProgress,
  countChecked,
  useCookingProgress,
} from "../cooking/cooking-progress.ts";
import { NotFound } from "../page/not-found.tsx";
import { BackButton, PageHeader } from "../page/page-header.tsx";
import { Page } from "../page/page.tsx";
import { SectionHeader } from "../page/section-header.tsx";
import { useGoBack } from "../page/use-go-back.ts";
import { useIsDesktop } from "../page/use-is-desktop.ts";
import { RecipePhoto } from "./recipe-photo.tsx";
import { useMealsSpace, useRecipe } from "./recipe-queries.ts";
import { displayTitle, type Recipe, type RecipeID } from "./recipe.ts";

export function RecipePage({ recipeId }: { recipeId: RecipeID }) {
  const space = useMealsSpace();
  const navigate = useNavigate();
  const goBack = useGoBack("/");
  const isDesktop = useIsDesktop();
  const recipe = useRecipe(recipeId);
  // Deleting leaves for the list; until it gets there, the emptied screen isn't "not found"
  const [deleting, setDeleting] = useState(false);

  async function deleteRecipe() {
    setDeleting(true);
    // On desktop the entry behind may be another recipe opened from the list,
    // not the list itself, so return to it directly
    if (isDesktop) void navigate({ to: "/", replace: true });
    else goBack();
    clearCookingProgress(recipeId);
    await space.delete("recipes", recipeId);
  }

  if (deleting || recipe === undefined) return null;
  if (recipe === null) return <NotFound />;
  return <RecipeView recipe={recipe} isDesktop={isDesktop} onDelete={() => void deleteRecipe()} />;
}

type RecipeViewProps = {
  recipe: Recipe;
  isDesktop: boolean;
  onDelete: () => void;
};

function RecipeView({ recipe, isDesktop, onDelete }: RecipeViewProps) {
  const navigate = useNavigate();
  const progress = useCookingProgress(recipe.id);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const lineCount = recipe.ingredients.length + recipe.steps.length;
  const checkedCount =
    countChecked(progress, recipe, "ingredients") + countChecked(progress, recipe, "steps");
  const cookLabel =
    checkedCount > 0 ? `Resume cooking · ${checkedCount} of ${lineCount} done` : "Start cooking";

  const edit = () =>
    void navigate({ to: "/recipes/$recipeId/edit", params: { recipeId: recipe.id } });
  const cook = () =>
    void navigate({ to: "/recipes/$recipeId/cook", params: { recipeId: recipe.id } });

  return (
    // The bottom padding clears the phone's cooking bar
    <Page className="max-lg:pb-[calc(var(--safe-bottom)+5rem)]">
      <PageHeader
        title={displayTitle(recipe)}
        // On desktop the list is beside it, so there's nothing to go back to
        leading={isDesktop ? undefined : <BackButton fallbackHref="/" />}
        actions={
          // Phones keep cooking in the bottom bar, desktop in the header
          <>
            <Menu>
              <MenuTrigger
                render={<Button intent="ghost" size="icon" aria-label="Recipe options" />}
              >
                <DotsThreeVerticalIcon />
              </MenuTrigger>
              <MenuPopup align="end">
                <MenuItem intent="danger" onClick={() => setConfirmingDelete(true)}>
                  <TrashIcon />
                  Delete
                </MenuItem>
              </MenuPopup>
            </Menu>
            <Button
              intent="ghost"
              size="icon"
              className="lg:hidden"
              aria-label="Edit recipe"
              onClick={edit}
            >
              <PencilSimpleIcon />
            </Button>
            <Button intent="secondary" className="max-lg:hidden" onClick={edit}>
              <PencilSimpleIcon />
              Edit
            </Button>
            <Button className="max-lg:hidden" disabled={lineCount === 0} onClick={cook}>
              <CookingPotIcon />
              {cookLabel}
            </Button>
          </>
        }
      />

      {recipe.description && <p className="whitespace-pre-line">{recipe.description}</p>}

      {recipe.tags.length > 0 && (
        <ul aria-label="Tags" className="flex flex-wrap gap-2">
          {recipe.tags.map((tag) => (
            <Badge key={tag} render={<li />}>
              {tag}
            </Badge>
          ))}
        </ul>
      )}

      {recipe.photo && (
        <div className="aspect-16/10 overflow-hidden rounded-content bg-surface-hover lg:aspect-5/2">
          <RecipePhoto photo={recipe.photo} />
        </div>
      )}

      {lineCount === 0 ? (
        <EmptyState
          icon={NotepadIcon}
          title="No ingredients or steps yet."
          detail="Edit the recipe to add them."
        />
      ) : (
        <div className="grid gap-7 lg:grid-cols-3 lg:gap-10">
          <section className="flex flex-col gap-2">
            <SectionHeader title="Ingredients" detail={String(recipe.ingredients.length)} />
            {recipe.ingredients.length === 0 ? (
              <p className="text-text-muted">None yet.</p>
            ) : (
              <ul className="flex flex-col gap-1">
                {recipe.ingredients.map((ingredient, index) => (
                  <li key={index} className="flex items-baseline gap-3">
                    {/* Notebook's note glyph */}
                    <span
                      aria-hidden="true"
                      className="size-1 shrink-0 -translate-y-0.75 rounded-full bg-text-muted"
                    />
                    {ingredient}
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className="flex flex-col gap-2 lg:col-span-2">
            <SectionHeader title="Steps" detail={String(recipe.steps.length)} />
            {recipe.steps.length === 0 ? (
              <p className="text-text-muted">None yet.</p>
            ) : (
              <ol className="flex flex-col gap-3.5">
                {recipe.steps.map((step, index) => (
                  <li key={index} className="flex gap-3">
                    <span className="w-4 shrink-0 font-display font-semibold text-text-muted tabular-nums">
                      {index + 1}
                    </span>
                    <span className="min-w-0">{step}</span>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>
      )}

      <div className="fixed inset-x-0 bottom-0 z-10 flex border-t border-border bg-bg px-4 pt-2 pb-[var(--safe-bottom)] lg:hidden">
        <Button className="flex-1" disabled={lineCount === 0} onClick={cook}>
          <CookingPotIcon />
          {cookLabel}
        </Button>
      </div>

      <Dialog open={confirmingDelete} onOpenChange={setConfirmingDelete}>
        <DialogPopup>
          <DialogTitle>Delete recipe?</DialogTitle>
          <DialogDescription>
            {displayTitle(recipe)} will be deleted. This can't be undone.
          </DialogDescription>
          <div className="flex justify-end gap-3">
            <DialogClose render={<Button intent="secondary" />}>Cancel</DialogClose>
            <Button
              intent="danger"
              onClick={() => {
                setConfirmingDelete(false);
                onDelete();
              }}
            >
              Delete
            </Button>
          </div>
        </DialogPopup>
      </Dialog>
    </Page>
  );
}

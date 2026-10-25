import { NotFound, Page, PageHeader, save, useLeaveDetail } from "@studio/app";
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
  DialogActions,
  DialogCancel,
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
import type { ReactNode } from "react";
import {
  clearCookingProgress,
  countChecked,
  useCookingProgress,
} from "../cooking/cooking-progress";
import { SectionHeader } from "../page/section-header";
import { RecipePhoto } from "./recipe-photo";
import { useMealsSpace, useRecipe } from "./recipe-queries";
import { displayTitle } from "./recipe";
import type { Recipe, RecipeID } from "./recipe";

export function RecipePage({ recipeId }: { recipeId: RecipeID }) {
  const space = useMealsSpace();
  const { leave, leaving, backButton } = useLeaveDetail("/");
  const recipe = useRecipe(recipeId);

  async function deleteRecipe() {
    leave();
    clearCookingProgress(recipeId);
    await space.delete("recipes", recipeId);
  }

  if (leaving || recipe === undefined) return null;
  if (recipe === null) return <NotFound />;
  return (
    <RecipeView recipe={recipe} backButton={backButton} onDelete={() => save(deleteRecipe())} />
  );
}

function RecipeView({
  recipe,
  backButton,
  onDelete,
}: {
  recipe: Recipe;
  backButton: ReactNode;
  onDelete: () => void;
}) {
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
    <Page>
      <PageHeader
        title={displayTitle(recipe)}
        leading={backButton}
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
          <DialogActions>
            <DialogCancel />
            <Button
              intent="danger"
              onClick={() => {
                setConfirmingDelete(false);
                onDelete();
              }}
            >
              Delete
            </Button>
          </DialogActions>
        </DialogPopup>
      </Dialog>
    </Page>
  );
}

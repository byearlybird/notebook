import { SunIcon } from "@phosphor-icons/react";
import { Checkbox } from "@studio/ui";
import { cva } from "class-variance-authority";
import { NotFound, RecipeReadError } from "../page/not-found.tsx";
import { DoneButton, PageHeader } from "../page/page-header.tsx";
import { Page } from "../page/page.tsx";
import { SectionHeader } from "../page/section-header.tsx";
import { useGoBack } from "../page/use-go-back.ts";
import { useRecipe } from "../recipes/recipe-queries.ts";
import { displayTitle, type Recipe, type RecipeID } from "../recipes/recipe.ts";
import {
  clearCookingProgress,
  countChecked,
  saveCookingProgress,
  useCookingProgress,
  withChecked,
  type CookingList,
} from "./cooking-progress.ts";
import { useScreenWakeLock } from "./use-screen-wake-lock.ts";

/**
 * Cooking mode: the recipe as one checklist, full screen, without the list
 * beside it. Leaving any other way than Done (the back gesture, a reload) keeps
 * what is checked, so the recipe can be picked up where it was left.
 */
export function CookPage({ recipeId }: { recipeId: RecipeID }) {
  const recipe = useRecipe(recipeId);
  const goBack = useGoBack(`/recipes/${recipeId}`);

  function finish() {
    clearCookingProgress(recipeId);
    goBack();
  }

  if (recipe.kind === "loading") return null;
  if (recipe.kind === "error") {
    // Leaves without finishing, so a read that fails once doesn't cost the checks
    return <RecipeReadError title="Cooking" leading={<DoneButton onClick={goBack} />} />;
  }
  if (recipe.data === null) return <NotFound />;
  return <Checklist recipe={recipe.data} onFinish={finish} />;
}

function Checklist({ recipe, onFinish }: { recipe: Recipe; onFinish: () => void }) {
  const progress = useCookingProgress(recipe.id);
  const screenOn = useScreenWakeLock();

  const toggle = (list: CookingList, index: number, checked: boolean) =>
    saveCookingProgress(recipe.id, withChecked(progress, list, index, checked));

  return (
    <Page className="gap-7">
      <PageHeader
        title={displayTitle(recipe)}
        leading={<DoneButton onClick={onFinish} />}
        actions={
          screenOn && (
            <p className="flex items-center gap-1.5 text-caption font-medium text-text-muted">
              <SunIcon aria-hidden="true" className="size-3.5" />
              Screen stays on
            </p>
          )
        }
      />
      {recipe.ingredients.length > 0 && (
        <section className="flex flex-col">
          <SectionHeader
            title="Ingredients"
            detail={`${countChecked(progress, recipe, "ingredients")} of ${recipe.ingredients.length}`}
          />
          {recipe.ingredients.map((ingredient, index) => (
            <ChecklistRow
              key={index}
              checked={progress.ingredients.has(index)}
              onCheckedChange={(checked) => toggle("ingredients", index, checked)}
            >
              {ingredient}
            </ChecklistRow>
          ))}
        </section>
      )}
      {recipe.steps.length > 0 && (
        <section className="flex flex-col">
          <SectionHeader
            title="Steps"
            detail={`${countChecked(progress, recipe, "steps")} of ${recipe.steps.length}`}
          />
          {recipe.steps.map((step, index) => (
            <ChecklistRow
              key={index}
              number={index + 1}
              checked={progress.steps.has(index)}
              onCheckedChange={(checked) => toggle("steps", index, checked)}
            >
              {step}
            </ChecklistRow>
          ))}
        </section>
      )}
    </Page>
  );
}

// Larger than body text, to read from a step back from the counter
const lineText = cva("min-w-0 text-heading font-normal", {
  variants: {
    checked: {
      true: "text-text-muted line-through decoration-border-strong",
      false: "",
    },
  },
});

type ChecklistRowProps = {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  /** A step's number; ingredients have none */
  number?: number;
  children: string;
};

/** One line to check off. The whole row is the target, for a hand that's busy or messy. */
function ChecklistRow({ checked, onCheckedChange, number, children }: ChecklistRowProps) {
  return (
    <label className="flex cursor-pointer items-start gap-4 border-b border-border py-3.5">
      <Checkbox className="mt-1" checked={checked} onCheckedChange={onCheckedChange} />
      {number !== undefined && (
        <span className="w-5 shrink-0 font-display text-heading text-text-muted tabular-nums">
          {number}
        </span>
      )}
      <span className={lineText({ checked })}>{children}</span>
    </label>
  );
}

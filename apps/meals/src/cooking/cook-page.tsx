import { CheckIcon, SunIcon } from "@phosphor-icons/react";
import { Checkbox } from "@studio/ui";
import { cva } from "class-variance-authority";
import { SectionHeader } from "../page/section-header";
import { useRecipe } from "../recipes/recipe-queries";
import { displayTitle } from "../recipes/recipe";
import type { Recipe, RecipeID } from "../recipes/recipe";
import {
  clearCookingProgress,
  countChecked,
  saveCookingProgress,
  useCookingProgress,
  withChecked,
} from "./cooking-progress";
import type { CookingList } from "./cooking-progress";
import { useScreenWakeLock } from "./use-screen-wake-lock";
import { NotFound, Page, PageHeader, useGoBack } from "@studio/app";
import { DoneButton } from "../page/done-button";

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

  if (recipe === undefined) return null;
  if (recipe === null) return <NotFound />;
  return <Checklist recipe={recipe} onFinish={finish} />;
}

function Checklist({ recipe, onFinish }: { recipe: Recipe; onFinish: () => void }) {
  const progress = useCookingProgress(recipe.id);
  const screenOn = useScreenWakeLock();

  const toggle = (list: CookingList, index: number, checked: boolean) =>
    saveCookingProgress(recipe.id, withChecked(progress, list, index, checked));

  return (
    // Centred: cooking fills the window, with no sidebar for a left edge to line up with
    <Page className="mx-auto max-w-3xl gap-7">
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

// A step's number is its checkbox: one mark on the left instead of a box and a number side by side
const stepMark = cva(
  "flex size-7 shrink-0 items-center justify-center rounded-full border text-control tracking-tight tabular-nums transition-colors duration-150 group-has-focus-visible/row:outline-2 group-has-focus-visible/row:outline-offset-2 group-has-focus-visible/row:outline-focus-ring motion-reduce:transition-none",
  {
    variants: {
      checked: {
        true: "border-action bg-action text-on-fill",
        false: "border-border-strong text-text-muted",
      },
    },
  },
);

/** One line to check off. The whole row is the target, for a hand that's busy or messy. */
function ChecklistRow({ checked, onCheckedChange, number, children }: ChecklistRowProps) {
  return (
    <label className="group/row flex cursor-pointer items-start gap-3 border-b border-border py-3.5">
      {number === undefined ? (
        <span className="flex w-7 shrink-0 justify-center pt-0.75">
          <Checkbox checked={checked} onCheckedChange={onCheckedChange} />
        </span>
      ) : (
        <>
          <Checkbox className="sr-only" checked={checked} onCheckedChange={onCheckedChange} />
          <span aria-hidden="true" className={stepMark({ checked })}>
            {checked ? <CheckIcon className="size-3.5" /> : number}
          </span>
        </>
      )}
      <span className={lineText({ checked })}>{children}</span>
    </label>
  );
}

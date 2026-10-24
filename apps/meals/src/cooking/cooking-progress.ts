import { Err, isRecord, Ok, parseArray, parseCount } from "@studio/utils";
import type { ParseError, Result } from "@studio/utils";
import { useMemo, useSyncExternalStore } from "react";
import type { Recipe, RecipeID } from "../recipes/recipe";

/**
 * What is checked off in cooking mode, by line position. It lives on this
 * device only and never syncs: it lasts from leaving cooking mode to coming
 * back, until Done clears it. Positions rather than text keep the recipe's
 * words out of storage the account doesn't manage; an edit that moves lines
 * mid-cook can leave a check on the wrong line, which a tap fixes.
 */
export type CookingProgress = {
  readonly ingredients: ReadonlySet<number>;
  readonly steps: ReadonlySet<number>;
};

export type CookingList = keyof CookingProgress;

export const NO_PROGRESS: CookingProgress = { ingredients: new Set(), steps: new Set() };

export function parseCookingProgress(json: string): Result<CookingProgress, ParseError> {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return Err({ kind: "invalid", label: "cooking progress" });
  }
  if (!isRecord(value)) return Err({ kind: "invalid", label: "cooking progress" });
  const ingredients = parseArray(value.ingredients, (item) => parseCount(item, "line"), "lines");
  if (!ingredients.ok) return ingredients;
  const steps = parseArray(value.steps, (item) => parseCount(item, "line"), "lines");
  if (!steps.ok) return steps;
  return Ok({ ingredients: new Set(ingredients.value), steps: new Set(steps.value) });
}

export function serializeCookingProgress(progress: CookingProgress): string {
  return JSON.stringify({ ingredients: [...progress.ingredients], steps: [...progress.steps] });
}

export function withChecked(
  progress: CookingProgress,
  list: CookingList,
  index: number,
  checked: boolean,
): CookingProgress {
  const lines = new Set(progress[list]);
  if (checked) lines.add(index);
  else lines.delete(index);
  return { ...progress, [list]: lines };
}

/** How many of a recipe's lines are checked, ignoring positions past the end of a list that shrank. */
export function countChecked(progress: CookingProgress, recipe: Recipe, list: CookingList): number {
  return recipe[list].filter((_, index) => progress[list].has(index)).length;
}

export function hasProgress(progress: CookingProgress): boolean {
  return progress.ingredients.size > 0 || progress.steps.size > 0;
}

const storageKey = (recipeId: RecipeID) => `meals:cooking:${recipeId}`;

// Other tabs hear about writes through the `storage` event, which never fires in
// the tab that wrote; these listeners stand in for it there.
const listeners = new Set<() => void>();

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  window.addEventListener("storage", onChange);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("storage", onChange);
  };
}

/** A recipe's cooking progress on this device, kept current across tabs. */
export function useCookingProgress(recipeId: RecipeID): CookingProgress {
  const stored = useSyncExternalStore(subscribe, () => localStorage.getItem(storageKey(recipeId)));
  return useMemo(() => {
    if (stored === null) return NO_PROGRESS;
    const parsed = parseCookingProgress(stored);
    if (parsed.ok) return parsed.value;
    // Only this app writes it, so a bad value is a past bug: start the recipe over.
    console.error("Ignoring unreadable cooking progress", parsed.error);
    return NO_PROGRESS;
  }, [stored]);
}

export function saveCookingProgress(recipeId: RecipeID, progress: CookingProgress): void {
  if (hasProgress(progress)) {
    localStorage.setItem(storageKey(recipeId), serializeCookingProgress(progress));
  } else {
    localStorage.removeItem(storageKey(recipeId));
  }
  for (const listener of listeners) listener();
}

export function clearCookingProgress(recipeId: RecipeID): void {
  saveCookingProgress(recipeId, NO_PROGRESS);
}

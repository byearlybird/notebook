import { isFileRef, type FileRef } from "@byearlybird/starling-client";
import { Err, Ok, type Branded, type ParseError, type Result } from "@studio/utils";

/** A recipe's ID, made by the device that created the recipe. */
export type RecipeID = Branded<string, "RecipeID">;

/**
 * The one recipe shape shared by the app and its stored collection. The
 * description is free text, line breaks and all. Ingredients and steps are free
 * text, one item per line as typed, in order: nothing about quantities or units
 * is enforced. The photo is a Starling file, synced and
 * encrypted like the record that names it.
 */
export type Recipe = {
  readonly id: RecipeID;
  readonly createdAt: string;
  readonly title: string;
  readonly description: string;
  readonly ingredients: readonly string[];
  readonly steps: readonly string[];
  readonly photo: FileRef | null;
};

/**
 * A stored recipe in the current shape. Recipes saved before descriptions or
 * photos lack those fields. Starling runs this on every read, on every device, so it must
 * stay pure and idempotent; like `type<Recipe>()`, it trusts the rest of the
 * record, which only this app writes.
 */
export function upgradeRecipe(stored: Record<string, unknown>): Recipe {
  return {
    ...stored,
    description: typeof stored.description === "string" ? stored.description : "",
    photo: isFileRef(stored.photo) ? stored.photo : null,
  } as Recipe;
}

/** What a person writes in a recipe, apart from its identity. */
export type RecipeContent = Pick<Recipe, "title" | "description" | "ingredients" | "steps">;

/** The title to show, which is empty until someone types one. */
export const displayTitle = (recipe: Recipe): string => recipe.title || "Untitled recipe";

export function parseRecipeID(value: unknown): Result<RecipeID, ParseError> {
  return typeof value === "string" && value.length > 0 && value.length <= 128
    ? Ok(value as RecipeID)
    : Err({ kind: "invalid", label: "recipe ID" });
}

export function newRecipe(title: string): Recipe {
  return {
    id: crypto.randomUUID() as RecipeID,
    createdAt: new Date().toISOString(),
    title,
    description: "",
    ingredients: [],
    steps: [],
    photo: null,
  };
}

/** Text typed one item per line, as its items: each line trimmed, blank lines left out. */
export function itemsFromText(text: string): string[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");
}

/**
 * The fields of `draft` that differ from `saved`. Saving only those means an
 * edit here never overwrites another device's edit to a field this one left
 * alone: the steps edited on a phone survive a title fixed on a laptop.
 */
export function changedContent(saved: RecipeContent, draft: RecipeContent): Partial<RecipeContent> {
  let changes: Partial<RecipeContent> = {};
  if (draft.title !== saved.title) changes = { ...changes, title: draft.title };
  if (draft.description !== saved.description) {
    changes = { ...changes, description: draft.description };
  }
  if (!sameItems(draft.ingredients, saved.ingredients)) {
    changes = { ...changes, ingredients: draft.ingredients };
  }
  if (!sameItems(draft.steps, saved.steps)) changes = { ...changes, steps: draft.steps };
  return changes;
}

const sameItems = (left: readonly string[], right: readonly string[]): boolean =>
  left.length === right.length && left.every((item, index) => item === right[index]);

/** Whether a search matches the recipe's title, description or any of its ingredients, ignoring case. */
export function matchesSearch(recipe: Recipe, search: string): boolean {
  const needle = search.trim().toLocaleLowerCase();
  if (needle === "") return true;
  return [recipe.title, recipe.description, ...recipe.ingredients].some((text) =>
    text.toLocaleLowerCase().includes(needle),
  );
}

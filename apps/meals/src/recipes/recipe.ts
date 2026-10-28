import { isFileRef, s } from "@byearlybird/starling-client";
import type { Infer } from "@byearlybird/starling-client";
import { parseID } from "@studio/utils";
import type { Branded, ParseError, Result } from "@studio/utils";

/** A recipe's ID, made by the device that created the recipe. */
export type RecipeID = Branded<string, "RecipeID">;

const newRecipeID = (): RecipeID => crypto.randomUUID() as RecipeID;

/**
 * The one recipe shape shared by the app and its stored collection; Starling
 * checks every local write against it. The description is free text, line
 * breaks and all. Ingredients and steps are free text, one item per line as
 * typed, in order: nothing about quantities or units is enforced. Tags are flat
 * labels, such as a cuisine, a diet or a meal, with no kind attached. The photo
 * is a Starling file, synced and encrypted like the record that names it.
 */
export const recipeSchema = s.object({
  id: s.default(s.string<RecipeID>(), newRecipeID),
  createdAt: s.default(s.string(), () => new Date().toISOString()),
  title: s.string(),
  description: s.default(s.string(), () => ""),
  ingredients: s.default(s.array(s.string()), () => []),
  steps: s.default(s.array(s.string()), () => []),
  tags: s.default(s.array(s.string()), () => []),
  photo: s.default(s.nullable(s.file()), () => null),
});
export type Recipe = Infer<typeof recipeSchema>;

/**
 * A stored recipe in the current shape. Recipes saved before descriptions,
 * photos or tags lack those fields, and a damaged one may hold the wrong type
 * in them. Starling runs this on every read, on every device, so it must stay
 * pure and idempotent. It trusts the rest of the record: Starling checks writes
 * against `recipeSchema`, never stored data.
 */
export function upgradeRecipe(stored: Record<string, unknown>): Recipe {
  const tags: readonly string[] = Array.isArray(stored.tags)
    ? stored.tags.filter((tag): tag is string => typeof tag === "string")
    : [];
  return {
    ...stored,
    description: typeof stored.description === "string" ? stored.description : "",
    tags,
    photo: isFileRef(stored.photo) ? stored.photo : null,
  } as Recipe;
}

/** What a person writes in a recipe, apart from its identity. */
export type RecipeContent = Pick<
  Recipe,
  "title" | "description" | "ingredients" | "steps" | "tags"
>;

/** The title to show, which is empty until someone types one. */
export const displayTitle = (recipe: Recipe): string => recipe.title || "Untitled recipe";

export function parseRecipeID(value: unknown): Result<RecipeID, ParseError> {
  return parseID<RecipeID>(value, "recipe ID");
}

/** Text typed one item per line, as its items: each line trimmed, blank lines left out. */
export function itemsFromText(text: string): string[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");
}

/**
 * Tags typed as a comma-separated list, as tags: each trimmed, blanks left out,
 * and a repeat that differs only in case dropped for the first spelling.
 */
export function tagsFromText(text: string): string[] {
  const tags: string[] = [];
  for (const part of text.split(",")) {
    const tag = part.trim();
    if (tag !== "" && !hasTag(tags, tag)) tags.push(tag);
  }
  return tags;
}

const hasTag = (tags: readonly string[], tag: string): boolean =>
  tags.some((existing) => existing.toLocaleLowerCase() === tag.toLocaleLowerCase());

/** Every tag on any recipe, once each in its first spelling, alphabetically. */
export function tagsInUse(recipes: readonly Recipe[]): string[] {
  const tags: string[] = [];
  for (const recipe of recipes) {
    for (const tag of recipe.tags) if (!hasTag(tags, tag)) tags.push(tag);
  }
  return tags.sort((left, right) => left.localeCompare(right));
}

/**
 * The tags in use worth offering while `text` is typed into the tags field:
 * those not already in it that contain what's typed after the last comma, so
 * "kor" offers "Korean" and an empty field offers them all.
 */
export function tagSuggestions(inUse: readonly string[], text: string): string[] {
  const parts = text.split(",");
  const typing = (parts.at(-1) ?? "").trim().toLocaleLowerCase();
  const chosen = tagsFromText(parts.slice(0, -1).join(","));
  return inUse.filter((tag) => !hasTag(chosen, tag) && tag.toLocaleLowerCase().includes(typing));
}

/**
 * `text` with the tag being typed after the last comma replaced by `tag`, and
 * a comma after it so the next one can be typed straight away.
 */
export function completeTag(text: string, tag: string): string {
  const lastComma = text.lastIndexOf(",");
  if (lastComma === -1) return `${tag}, `;
  return `${text.slice(0, lastComma)}, ${tag}, `;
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
  if (!sameItems(draft.tags, saved.tags)) changes = { ...changes, tags: draft.tags };
  return changes;
}

const sameItems = (left: readonly string[], right: readonly string[]): boolean =>
  left.length === right.length && left.every((item, index) => item === right[index]);

/** Whether a search matches the recipe's title, description, ingredients or tags, ignoring case. */
export function matchesSearch(recipe: Recipe, search: string): boolean {
  const needle = search.trim().toLocaleLowerCase();
  if (needle === "") return true;
  return [recipe.title, recipe.description, ...recipe.ingredients, ...recipe.tags].some((text) =>
    text.toLocaleLowerCase().includes(needle),
  );
}

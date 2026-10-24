import { Err, isRecord, Ok, parseArray, parseString } from "@studio/utils";
import type { ParseError, Result } from "@studio/utils";
import { decodeHTML } from "entities";
import { itemsFromText, tagsFromText } from "./recipe";
import type { RecipeContent } from "./recipe";

/**
 * A schema.org Recipe, as JSON-LD, as the content of a new recipe: pasted, or
 * a recipe page's blocks from the Worker's `/import`. The JSON may be the
 * Recipe itself, or arrays and `@graph`s of nodes, as recipe sites publish it.
 * Only what Meals keeps is read: the name, description, ingredients, steps and
 * tags. Steps are flattened in order, so a HowToSection's own name ("Prep",
 * "Cook") is dropped rather than becoming a step to check off. Times, yield,
 * the image and the rest are left out. An ingredient or step of a shape this
 * doesn't know refuses the whole recipe; tags are extras, so an odd one is
 * skipped instead (see `tagsOf`).
 */
export function parseSchemaOrgRecipe(json: string): Result<RecipeContent, ParseError> {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return Err({ kind: "invalid", label: "JSON" });
  }
  const recipe = nodesOf(value).find((node) => isRecord(node) && hasType(node, "Recipe"));
  if (!isRecord(recipe)) return Err({ kind: "invalid", label: "schema.org recipe" });

  const title = parseOptionalText(recipe.name, "recipe name");
  if (!title.ok) return title;
  const description = parseOptionalText(recipe.description, "recipe description");
  if (!description.ok) return description;
  const ingredients = parseArray(
    listOf(recipe.recipeIngredient),
    (item) => parseString(item, "recipe ingredients"),
    "recipe ingredients",
  );
  if (!ingredients.ok) return ingredients;
  const steps = parseInstructions(recipe.recipeInstructions);
  if (!steps.ok) return steps;
  return Ok({
    title: title.value,
    description: description.value,
    ingredients: ingredients.value.flatMap((text) => itemsFromText(plainText(text))),
    steps: steps.value,
    tags: tagsOf(recipe),
  });
}

/** Every node in arrays and `@graph`s at any depth, as a page's several JSON-LD blocks nest them. */
function nodesOf(value: unknown): unknown[] {
  if (Array.isArray(value)) return value.flatMap(nodesOf);
  if (isRecord(value) && Array.isArray(value["@graph"])) return nodesOf(value["@graph"]);
  return [value];
}

/** Whether a JSON-LD node's `@type`, one type or several, includes `type`. */
function hasType(node: Record<string, unknown>, type: string): boolean {
  const types = node["@type"];
  return types === type || (Array.isArray(types) && types.includes(type));
}

/**
 * A field's values: schema.org lets most fields hold one value or a list, or be
 * left out, which generated JSON-LD often writes as null.
 */
function listOf(value: unknown): unknown[] {
  if (value === undefined || value === null) return [];
  if (Array.isArray(value)) return value;
  return [value];
}

function parseOptionalText(value: unknown, label: string): Result<string, ParseError> {
  if (value === undefined || value === null) return Ok("");
  const text = parseString(value, label);
  return text.ok ? Ok(plainText(text.value).trim()) : text;
}

/** Instructions, flattened into steps. */
function parseInstructions(value: unknown): Result<string[], ParseError> {
  const steps = parseArray(listOf(value), parseInstruction, "recipe instructions");
  return steps.ok ? Ok(steps.value.flat()) : steps;
}

/** Text, a HowToStep, or a HowToSection or ItemList of more instructions. */
function parseInstruction(item: unknown): Result<string[], ParseError> {
  if (typeof item === "string") return Ok(itemsFromText(plainText(item)));
  if (!isRecord(item)) return Err(INVALID_INSTRUCTIONS);
  if (hasType(item, "HowToSection") || hasType(item, "ItemList")) {
    return parseInstructions(item.itemListElement);
  }
  if (!hasType(item, "HowToStep")) return Err(INVALID_INSTRUCTIONS);
  // Some sites put a step's words in its name and leave out its text
  const text = item.text ?? item.name;
  return typeof text === "string" ? Ok(itemsFromText(plainText(text))) : Err(INVALID_INSTRUCTIONS);
}

const INVALID_INSTRUCTIONS: ParseError = { kind: "invalid", label: "recipe instructions" };

/**
 * schema.org text is plain, but WordPress recipe plugins and others publish it
 * HTML-encoded ("&frac12; cup", "Mom&#039;s") and sometimes with tags left in.
 * Tags go first, a line break or the end of a paragraph or list item becoming a
 * new line, so steps published as one "<ol><li>…</li></ol>" stay separate
 * steps, and so that an encoded "&lt;" decodes to text rather than being taken
 * for a tag.
 */
function plainText(text: string): string {
  return decodeHTML(
    text.replace(/<br\s*\/?>|<\/(?:p|li|div|h[1-6])\s*>/gi, "\n").replace(/<[^>]*>/g, ""),
  );
}

/**
 * Tags from the fields that say what kind of recipe it is: its categories
 * ("Soup", or "Breakfast, Brunch" in one text), cuisines and diets. Keywords
 * are left out, since sites fill them for search engines ("hummus recipe, what
 * is hummus", an author's name), which would bury the tags worth having.
 */
function tagsOf(recipe: Record<string, unknown>): string[] {
  const diets = textsOf(recipe.suitableForDiet).flatMap(
    (diet) => DIET_TAGS.get(dietName(diet)) ?? [],
  );
  const texts = [...textsOf(recipe.recipeCategory), ...textsOf(recipe.recipeCuisine), ...diets];
  return tagsFromText(texts.join(","));
}

/** A field's texts, skipping anything else in it. */
function textsOf(value: unknown): string[] {
  return listOf(value)
    .filter((item): item is string => typeof item === "string")
    .map(plainText);
}

/** "https://schema.org/VeganDiet", "schema:VeganDiet" or "VeganDiet" as "VeganDiet". */
const dietName = (diet: string): string => (diet.split(/[/:]/).at(-1) ?? "").trim();

/** schema.org's RestrictedDiet values, as tags. */
const DIET_TAGS: ReadonlyMap<string, string> = new Map([
  ["DiabeticDiet", "Diabetic"],
  ["GlutenFreeDiet", "Gluten-free"],
  ["HalalDiet", "Halal"],
  ["HinduDiet", "Hindu"],
  ["KosherDiet", "Kosher"],
  ["LowCalorieDiet", "Low-calorie"],
  ["LowFatDiet", "Low-fat"],
  ["LowLactoseDiet", "Low-lactose"],
  ["LowSaltDiet", "Low-salt"],
  ["VeganDiet", "Vegan"],
  ["VegetarianDiet", "Vegetarian"],
]);

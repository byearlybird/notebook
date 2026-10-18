import { orThrow } from "@studio/utils";
import { expect, test } from "vite-plus/test";
import {
  changedContent,
  itemsFromText,
  matchesSearch,
  parseRecipeID,
  upgradeRecipe,
  type Recipe,
  type RecipeContent,
} from "../src/recipes/recipe.ts";

const pasta: Recipe = {
  id: orThrow(parseRecipeID("00000000-0000-4000-8000-000000000001"), "Test recipe ID"),
  createdAt: "2026-10-16T12:00:00.000Z",
  title: "Weeknight tomato pasta",
  description: "Pantry staples, on the table in twenty minutes.\nBetter with fresh basil.",
  ingredients: ["1 lb spaghetti", "1 can whole tomatoes", "Big handful of basil"],
  steps: ["Boil the water.", "Make the sauce."],
  photo: null,
};

test("text becomes one item per line, trimmed, without blank lines", () => {
  expect(itemsFromText("  1 lb spaghetti \n\n   \nSalt\r\n")).toEqual(["1 lb spaghetti", "Salt"]);
  expect(itemsFromText("")).toEqual([]);
});

test("a draft saves only the fields it changed", () => {
  const draft: RecipeContent = { ...pasta, steps: ["Boil the water.", "Make the sauce.", "Eat."] };
  expect(changedContent(pasta, draft)).toEqual({ steps: draft.steps });
});

test("an unchanged draft saves nothing, even as new arrays", () => {
  const draft: RecipeContent = {
    title: pasta.title,
    description: pasta.description,
    ingredients: [...pasta.ingredients],
    steps: [...pasta.steps],
  };
  expect(changedContent(pasta, draft)).toEqual({});
});

test("reordering lines counts as a change", () => {
  const draft: RecipeContent = { ...pasta, ingredients: pasta.ingredients.toReversed() };
  expect(changedContent(pasta, draft)).toEqual({ ingredients: draft.ingredients });
});

test("search matches titles, descriptions and ingredients, ignoring case and surrounding space", () => {
  expect(matchesSearch(pasta, "  TOMATO ")).toBe(true);
  expect(matchesSearch(pasta, "twenty minutes")).toBe(true);
  expect(matchesSearch(pasta, "basil")).toBe(true);
  expect(matchesSearch(pasta, "sauce")).toBe(false);
  expect(matchesSearch(pasta, "")).toBe(true);
});

test("recipes saved before descriptions and photos read back without them", () => {
  const { description, photo, ...stored } = pasta;
  expect([description, photo]).toEqual([pasta.description, null]);
  expect(upgradeRecipe(stored)).toEqual({ ...pasta, description: "" });
});

test("a description edit saves only the description", () => {
  const draft: RecipeContent = { ...pasta, description: "Quick and cheap." };
  expect(changedContent(pasta, draft)).toEqual({ description: "Quick and cheap." });
});

test("upgrading keeps a recipe's photo and changes nothing on a second pass", () => {
  const photo = {
    "~file": 1,
    blobID: "AAAAAAAAAAAAAAAAAAAAAA",
    key: "BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB",
    size: 1024,
    type: "image/jpeg",
    chunkSize: 65536,
  };
  const upgraded = upgradeRecipe({ ...pasta, photo });
  expect(upgraded.photo).toEqual(photo);
  expect(upgradeRecipe(upgraded)).toEqual(upgraded);
});

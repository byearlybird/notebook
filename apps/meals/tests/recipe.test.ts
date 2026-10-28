import { orThrow } from "@studio/utils";
import { expect, test } from "vite-plus/test";
import {
  changedContent,
  completeTag,
  itemsFromText,
  matchesSearch,
  parseRecipeID,
  tagsFromText,
  tagsInUse,
  tagSuggestions,
  upgradeRecipe,
} from "../src/recipes/recipe";
import type { Recipe, RecipeContent } from "../src/recipes/recipe";

const pasta: Recipe = {
  id: orThrow(parseRecipeID("00000000-0000-4000-8000-000000000001"), "Test recipe ID"),
  createdAt: "2026-10-16T12:00:00.000Z",
  title: "Weeknight tomato pasta",
  description: "Pantry staples, on the table in twenty minutes.\nBetter with fresh basil.",
  ingredients: ["1 lb spaghetti", "1 can whole tomatoes", "Big handful of basil"],
  steps: ["Boil the water.", "Make the sauce."],
  tags: ["Italian", "vegetarian"],
  photo: null,
};

test("text becomes one item per line, trimmed, without blank lines", () => {
  expect(itemsFromText("  1 lb spaghetti \n\n   \nSalt\r\n")).toEqual(["1 lb spaghetti", "Salt"]);
  expect(itemsFromText("")).toEqual([]);
});

test("a draft saves only the fields it changed, comparing lists by their lines in order", () => {
  const unchanged: RecipeContent = {
    title: pasta.title,
    description: pasta.description,
    ingredients: [...pasta.ingredients],
    steps: [...pasta.steps],
    tags: [...pasta.tags],
  };
  expect(changedContent(pasta, unchanged)).toEqual({});

  const reordered = pasta.ingredients.toReversed();
  const draft: RecipeContent = {
    ...pasta,
    description: "Quick and cheap.",
    ingredients: reordered,
    tags: ["Italian"],
  };
  expect(changedContent(pasta, draft)).toEqual({
    description: "Quick and cheap.",
    ingredients: reordered,
    tags: ["Italian"],
  });
});

test("search matches titles, descriptions, ingredients and tags, ignoring case and surrounding space", () => {
  expect(matchesSearch(pasta, "  TOMATO ")).toBe(true);
  expect(matchesSearch(pasta, "twenty minutes")).toBe(true);
  expect(matchesSearch(pasta, "basil")).toBe(true);
  expect(matchesSearch(pasta, "VEGETARIAN")).toBe(true);
  expect(matchesSearch(pasta, "sauce")).toBe(false);
  expect(matchesSearch(pasta, "")).toBe(true);
});

test("recipes saved before descriptions, photos and tags read back without them, damaged ones without the damage; later ones unchanged", () => {
  const { description: _d, photo: _p, tags: _t, ...stored } = pasta;
  expect(upgradeRecipe(stored)).toEqual({ ...pasta, description: "", tags: [] });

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

  const damaged = { ...pasta, description: null, tags: ["Italian", 7], photo: "pasta.jpg" };
  expect(upgradeRecipe(damaged)).toMatchObject({ description: "", tags: ["Italian"], photo: null });
});

test("tags are typed comma-separated, trimmed, without blanks or repeats that differ only in case", () => {
  expect(tagsFromText(" Korean ,, vegan,korean, Dinner ,")).toEqual(["Korean", "vegan", "Dinner"]);
  expect(tagsFromText("")).toEqual([]);
});

test("tags in use are listed once, in their first spelling, alphabetically", () => {
  const soup: Recipe = { ...pasta, tags: ["Korean", "VEGETARIAN", "dinner"] };
  expect(tagsInUse([pasta, soup])).toEqual(["dinner", "Italian", "Korean", "vegetarian"]);
});

test("suggestions match what's typed after the last comma and leave out tags already chosen", () => {
  const inUse = ["dinner", "Italian", "Korean", "vegetarian"];
  expect(tagSuggestions(inUse, "")).toEqual(inUse);
  expect(tagSuggestions(inUse, "kor")).toEqual(["Korean"]);
  expect(tagSuggestions(inUse, "korean, ")).toEqual(["dinner", "Italian", "vegetarian"]);
  expect(tagSuggestions(inUse, "Korean, ve")).toEqual(["vegetarian"]);
});

test("completing a tag replaces what's typed after the last comma and starts the next", () => {
  expect(completeTag("", "Korean")).toBe("Korean, ");
  expect(completeTag("kor", "Korean")).toBe("Korean, ");
  expect(completeTag("Korean, ve", "vegetarian")).toBe("Korean, vegetarian, ");
  expect(tagsFromText(completeTag("Korean,", "dinner"))).toEqual(["Korean", "dinner"]);
});

import { orThrow } from "@studio/utils";
import { expect, test } from "vite-plus/test";
import {
  countChecked,
  hasProgress,
  NO_PROGRESS,
  parseCookingProgress,
  serializeCookingProgress,
  withChecked,
} from "../src/cooking/cooking-progress";
import { parseRecipeID } from "../src/recipes/recipe";
import type { Recipe } from "../src/recipes/recipe";

const recipe: Recipe = {
  id: orThrow(parseRecipeID("00000000-0000-4000-8000-000000000001"), "Test recipe ID"),
  createdAt: "2026-10-16T12:00:00.000Z",
  title: "Overnight oats",
  description: "",
  ingredients: ["1 cup rolled oats", "1 cup milk"],
  steps: ["Stir together.", "Refrigerate overnight."],
  tags: [],
  photo: null,
};

test("checks survive being stored and read back", () => {
  const progress = withChecked(withChecked(NO_PROGRESS, "ingredients", 1, true), "steps", 0, true);
  const stored = orThrow(parseCookingProgress(serializeCookingProgress(progress)), "Progress");
  expect([...stored.ingredients]).toEqual([1]);
  expect([...stored.steps]).toEqual([0]);
});

test("unchecking the last line leaves no progress", () => {
  const progress = withChecked(withChecked(NO_PROGRESS, "steps", 1, true), "steps", 1, false);
  expect(hasProgress(progress)).toBe(false);
});

test("lines past the end of a list that shrank aren't counted", () => {
  const progress = withChecked(withChecked(NO_PROGRESS, "steps", 0, true), "steps", 5, true);
  expect(countChecked(progress, recipe, "steps")).toBe(1);
});

test("unreadable stored progress is refused rather than half-read", () => {
  expect(parseCookingProgress("not json").ok).toBe(false);
  expect(parseCookingProgress('{"ingredients":[0]}').ok).toBe(false);
  expect(parseCookingProgress('{"ingredients":[-1],"steps":[]}').ok).toBe(false);
});

import { expect, test } from "vite-plus/test";
import {
  iconEatenBefore,
  iconOnSave,
  namesWithoutIcons,
  parseIconReply,
} from "../src/meals/choose-meal-icon";
import type { Meal, MealID } from "../src/meals/meal-schema";

function snack(name: string, icon?: string | null): Meal {
  const id = crypto.randomUUID() as MealID;
  return { kind: "snack", id, name, health: 3, eatenAt: "2026-11-09T12:00:00.000Z", icon };
}

test("iconEatenBefore reuses the icon of a meal with the same name, whatever its case", () => {
  const meals = [snack("Apple"), snack("apple", "orange"), snack("Salmon", "fish")];
  expect(iconEatenBefore(meals, "APPLE")).toBe("orange");
  expect(iconEatenBefore(meals, "Pear")).toBeUndefined();
});

test("iconEatenBefore passes over an icon this version doesn't have", () => {
  expect(iconEatenBefore([snack("Taco", "taco")], "Taco")).toBeUndefined();
});

test("iconOnSave leaves an unchanged name's icon alone", () => {
  expect(iconOnSave([snack("Apple", "orange")], "Apple", "Apple")).toBeUndefined();
});

test("iconOnSave gives a renamed meal the new name's icon, not its old one", () => {
  const meals = [snack("Apple", "orange"), snack("Salmon", "fish")];
  expect(iconOnSave(meals, "salmon", "Apple")).toBe("fish");
  expect(iconOnSave(meals, "Pear", "Apple")).toBeNull();
});

test("iconOnSave gives a new meal the icon its name got before, else null", () => {
  const meals = [snack("Apple", "orange")];
  expect(iconOnSave(meals, "apple", undefined)).toBe("orange");
  expect(iconOnSave(meals, "Pear", undefined)).toBeNull();
});

test("namesWithoutIcons lists each name still waiting once, as first spelled", () => {
  const meals = [snack("Apple"), snack("apple"), snack("Salmon", "fish"), snack("Pear", null)];
  expect(namesWithoutIcons(meals)).toEqual(["Apple", "Pear"]);
});

test("parseIconReply takes a known icon and refuses anything else", () => {
  expect(parseIconReply('{"icon":"fish"}')).toEqual({ ok: true, value: "fish" });
  expect(parseIconReply('{"icon":"taco"}').ok).toBe(false);
  expect(parseIconReply('{"icon":"toString"}').ok).toBe(false);
  expect(parseIconReply('{"icon":7}').ok).toBe(false);
  expect(parseIconReply("[]").ok).toBe(false);
  expect(parseIconReply("not json").ok).toBe(false);
});

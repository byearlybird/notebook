import { describe, expect, test } from "vite-plus/test";
import type { Meal, MealID } from "../src/meals/meal-schema";
import { groupByDay, suggestNames } from "../src/meals/timeline";

const meal = (name: string, eatenAt: Date, fullness = 6, health = 4): Meal => ({
  id: crypto.randomUUID() as MealID,
  kind: "meal",
  name,
  fullness,
  health,
  eatenAt: eatenAt.toISOString(),
});

describe("groupByDay", () => {
  test("splits at local midnight and averages each day", () => {
    const days = groupByDay([
      meal("Dinner", new Date(2026, 10, 9, 19, 0), 8, 2),
      meal("Breakfast", new Date(2026, 10, 9, 0, 10), 6, 4),
      meal("Snack", new Date(2026, 10, 8, 23, 50), 5, 3),
    ]);

    expect(days.map((day) => day.meals.map((m) => m.name))).toEqual([
      ["Dinner", "Breakfast"],
      ["Snack"],
    ]);
    expect(days[0]?.fullnessAverage).toBe(7);
    expect(days[0]?.healthAverage).toBe(3);
  });
});

const snack = (name: string, eatenAt: Date, health: number): Meal => ({
  id: crypto.randomUUID() as MealID,
  kind: "snack",
  name,
  health,
  eatenAt: eatenAt.toISOString(),
});

describe("groupByDay with snacks", () => {
  test("averages fullness over meals only, and health over everything", () => {
    const days = groupByDay([
      snack("Crisps", new Date(2026, 10, 9, 15, 0), 1),
      meal("Lunch", new Date(2026, 10, 9, 12, 0), 7, 5),
      snack("Apple", new Date(2026, 10, 8, 10, 0), 5),
    ]);

    expect(days[0]?.fullnessAverage).toBe(7);
    expect(days[0]?.healthAverage).toBe(3);
    // A day of only snacks has no fullness to average
    expect(days[1]?.fullnessAverage).toBeNull();
    expect(days[1]?.healthAverage).toBe(5);
  });
});

describe("suggestNames", () => {
  const at = new Date(2026, 10, 9);
  const meals = [
    meal("Oatmeal", at),
    meal("Chicken salad", at),
    meal("Chicken salad", at),
    meal("Chicken soup", at),
  ];

  test("offers the most eaten first", () => {
    expect(suggestNames(meals, "")).toEqual(["Chicken salad", "Oatmeal", "Chicken soup"]);
  });

  test("narrows to what's typed, ignoring case, and drops an exact match", () => {
    expect(suggestNames(meals, "chick")).toEqual(["Chicken salad", "Chicken soup"]);
    expect(suggestNames(meals, "oatmeal ")).toEqual([]);
  });

  test("counts names differing only in case as one food", () => {
    const spelled = [meal("oatmeal", at), meal("Oatmeal", at), meal("Soup", at)];

    expect(suggestNames(spelled, "")).toEqual(["oatmeal", "Soup"]);
  });
});

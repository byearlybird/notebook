import { describe, expect, test } from "vite-plus/test";
import type { Meal, MealID } from "../src/meals/meal-schema";
import { summarizeMonths, summarizeRange } from "../src/trends/trends";

let nextId = 0;
function meal(eatenAt: Date, fullness: number, health: number): Meal {
  nextId += 1;
  return {
    id: `meal-${nextId}` as MealID,
    kind: "meal",
    name: "Lunch",
    fullness,
    health,
    eatenAt: eatenAt.toISOString(),
  };
}

function snack(eatenAt: Date, health: number): Meal {
  nextId += 1;
  return {
    id: `meal-${nextId}` as MealID,
    kind: "snack",
    name: "Apple",
    health,
    eatenAt: eatenAt.toISOString(),
  };
}

// Local times, so the tests hold in any time zone
const now = new Date(2026, 10, 9, 20, 0);

describe("summarizeRange", () => {
  test("counts today and the days before it, and compares with the span before that", () => {
    const meals = [
      meal(new Date(2026, 10, 9, 8, 0), 6, 4), // today
      meal(new Date(2026, 10, 3, 0, 5), 9, 2), // first day of the 7, just after midnight
      meal(new Date(2026, 10, 2, 23, 55), 7, 5), // last day of the previous 7
      meal(new Date(2026, 9, 27, 12, 0), 3, 1), // first day of the previous 7
      meal(new Date(2026, 9, 26, 23, 0), 6, 4), // outside both
    ];

    const { current, previous, days } = summarizeRange(meals, 7, now);

    expect(current).toEqual({
      mealCount: 2,
      snackCount: 0,
      dayCount: 2,
      snacksPerDay: 0,
      fullnessOnTarget: 0.5,
      healthOnTarget: 0.5,
      fullnessAverage: 7.5,
      healthAverage: 3,
    });
    expect(previous.mealCount).toBe(2);
    expect(previous.fullnessOnTarget).toBe(0.5);
    expect(days.map((day) => day.date.getDate())).toEqual([3, 4, 5, 6, 7, 8, 9]);
  });

  test("averages each day and leaves days without meals empty", () => {
    const meals = [
      meal(new Date(2026, 10, 9, 8, 0), 6, 4),
      meal(new Date(2026, 10, 9, 19, 0), 8, 2),
      meal(new Date(2026, 10, 7, 12, 0), 5, 5),
    ];

    const { days } = summarizeRange(meals, 7, now);

    expect(days.map((day) => day.fullness)).toEqual([null, null, null, null, 5, null, 7]);
    expect(days.map((day) => day.health)).toEqual([null, null, null, null, 5, null, 3]);
  });

  test("reports nothing rather than zero for a period without meals", () => {
    const { current } = summarizeRange([], 30, now);

    expect(current).toEqual({
      mealCount: 0,
      snackCount: 0,
      dayCount: 0,
      snacksPerDay: null,
      fullnessOnTarget: null,
      healthOnTarget: null,
      fullnessAverage: null,
      healthAverage: null,
    });
  });
});

describe("snacks", () => {
  test("count for health and snacks a day, but not for fullness", () => {
    const eaten = [
      meal(new Date(2026, 10, 9, 12, 0), 6, 4),
      snack(new Date(2026, 10, 9, 15, 0), 1),
      snack(new Date(2026, 10, 9, 21, 0), 2),
      snack(new Date(2026, 10, 8, 10, 0), 5),
    ];

    const { current, days } = summarizeRange(eaten, 7, now);

    expect(current).toEqual({
      mealCount: 1,
      snackCount: 3,
      dayCount: 2,
      snacksPerDay: 1.5,
      fullnessOnTarget: 1,
      healthOnTarget: 0.5,
      fullnessAverage: 6,
      healthAverage: 3,
    });
    // The day with only a snack has health to chart, but no fullness
    expect(days.at(-2)).toMatchObject({ fullness: null, health: 5 });
  });

  test("leave a month's fullness empty, and stay out of its share on both targets", () => {
    const months = summarizeMonths([
      meal(new Date(2026, 10, 2, 12, 0), 6, 4), // both
      snack(new Date(2026, 10, 3, 12, 0), 1),
      snack(new Date(2026, 9, 3, 12, 0), 5),
    ]);

    expect(months).toEqual([
      expect.objectContaining({ mealCount: 1, snackCount: 1, fullnessAverage: 6, bothOnTarget: 1 }),
      expect.objectContaining({
        mealCount: 0,
        snackCount: 1,
        fullnessAverage: null,
        bothOnTarget: 0,
      }),
    ]);
  });
});

describe("summarizeMonths", () => {
  test("groups by local month, newest first, counting meals on both targets", () => {
    const meals = [
      meal(new Date(2026, 9, 31, 23, 30), 6, 4), // both
      meal(new Date(2026, 9, 1, 0, 30), 7, 3), // fullness only
      meal(new Date(2026, 10, 1, 0, 30), 9, 5), // health only
    ];

    const months = summarizeMonths(meals);

    expect(months.map((month) => [month.month.getMonth(), month.mealCount])).toEqual([
      [10, 1],
      [9, 2],
    ]);
    expect(months[0]?.bothOnTarget).toBe(0);
    expect(months[1]?.bothOnTarget).toBe(0.5);
    expect(months[1]?.healthAverage).toBe(3.5);
  });
});

import { localDayKey } from "@studio/utils";
import type { DayKey } from "@studio/utils";
import type { Meal } from "./meal-schema";

type TimelineDay = {
  key: DayKey;
  date: Date;
  meals: Meal[];
  /** Null on a day of only snacks */
  fullnessAverage: number | null;
  healthAverage: number;
};

function average(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  let sum = 0;
  for (const value of values) sum += value;
  return sum / values.length;
}

/** The fullness ratings among them: meals have one, snacks don't */
function fullnessRatings(meals: readonly Meal[]): number[] {
  const ratings: number[] = [];
  for (const meal of meals) if (meal.kind === "meal") ratings.push(meal.fullness);
  return ratings;
}

/** Runs of meals eaten on the same local day, in the order given (newest first on the timeline) */
function groupByDay(meals: readonly Meal[]): TimelineDay[] {
  const days: { key: DayKey; date: Date; meals: Meal[] }[] = [];
  for (const meal of meals) {
    const date = new Date(meal.eatenAt);
    const key = localDayKey(date);
    const last = days.at(-1);
    if (last?.key === key) last.meals.push(meal);
    else days.push({ key, date, meals: [meal] });
  }
  return days.map((day) => ({
    ...day,
    fullnessAverage: average(fullnessRatings(day.meals)),
    // A day has at least one meal or snack, so this is never null
    healthAverage: average(day.meals.map((meal) => meal.health)) ?? 0,
  }));
}

/**
 * Names to log again with a tap: the most often eaten first, narrowed to those
 * containing what's typed. A name typed out in full is no longer suggested.
 * Names differing only in case are one food, shown as first spelled in `meals`.
 */
function suggestNames(meals: readonly Meal[], typed: string, limit = 4): string[] {
  const query = typed.trim().toLowerCase();
  const foods = new Map<string, { name: string; count: number }>();
  for (const meal of meals) {
    const key = meal.name.toLowerCase();
    const food = foods.get(key);
    if (food) food.count += 1;
    else foods.set(key, { name: meal.name, count: 1 });
  }
  return [...foods]
    .filter(([key]) => query === "" || (key.includes(query) && key !== query))
    .sort(([, a], [, b]) => b.count - a.count)
    .slice(0, limit)
    .map(([, food]) => food.name);
}

export { average, fullnessRatings, groupByDay, suggestNames };
export type { TimelineDay };

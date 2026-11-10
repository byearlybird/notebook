import { addDays, dateRange, localDayKey, startOfDay } from "@studio/utils";
import type { DayKey } from "@studio/utils";
import type { Meal } from "../meals/meal-schema";
import { onFullnessTarget, onHealthTarget } from "../meals/scales";
import { average, fullnessRatings } from "../meals/timeline";

const RANGES = [7, 30, 90] as const;
type RangeDays = (typeof RANGES)[number];

/**
 * Shares are 0 to 1. Fullness counts meals only, health meals and snacks. A
 * figure is null when there's nothing in the period to count.
 */
type PeriodSummary = {
  mealCount: number;
  snackCount: number;
  dayCount: number;
  /** Snacks on each day with anything logged */
  snacksPerDay: number | null;
  fullnessOnTarget: number | null;
  healthOnTarget: number | null;
  fullnessAverage: number | null;
  healthAverage: number | null;
};

type DayAverage = { date: Date; fullness: number | null; health: number | null };

type MonthSummary = {
  /** The first of the month, local time */
  month: Date;
  mealCount: number;
  snackCount: number;
  /** Null in a month of only snacks */
  fullnessAverage: number | null;
  healthAverage: number;
  /** Share of meals (not snacks) on both targets at once */
  bothOnTarget: number;
};

function share<T>(items: readonly T[], test: (item: T) => boolean): number | null {
  if (items.length === 0) return null;
  return items.filter(test).length / items.length;
}

function summarize(eaten: readonly Meal[]): PeriodSummary {
  const fullness = fullnessRatings(eaten);
  const snackCount = eaten.length - fullness.length;
  const dayCount = new Set(eaten.map((meal) => localDayKey(new Date(meal.eatenAt)))).size;
  return {
    mealCount: fullness.length,
    snackCount,
    dayCount,
    snacksPerDay: dayCount === 0 ? null : snackCount / dayCount,
    fullnessOnTarget: share(fullness, onFullnessTarget),
    healthOnTarget: share(eaten, (meal) => onHealthTarget(meal.health)),
    fullnessAverage: average(fullness),
    healthAverage: average(eaten.map((meal) => meal.health)),
  };
}

/**
 * The last `rangeDays` local days up to and including today, the same span
 * before it to compare with, and each day's averages for the charts. Days are
 * calendar days, so a range keeps its length across a daylight-saving change.
 */
function summarizeRange(meals: readonly Meal[], rangeDays: RangeDays, now: Date) {
  const today = startOfDay(now);
  const start = addDays(today, -(rangeDays - 1));
  const previousStart = addDays(start, -rangeDays);
  const end = addDays(today, 1);

  const current: Meal[] = [];
  const previous: Meal[] = [];
  const byDay = new Map<DayKey, Meal[]>();
  for (const meal of meals) {
    const eatenAt = new Date(meal.eatenAt);
    if (eatenAt >= start && eatenAt < end) {
      current.push(meal);
      const key = localDayKey(eatenAt);
      const day = byDay.get(key);
      if (day) day.push(meal);
      else byDay.set(key, [meal]);
    } else if (eatenAt >= previousStart && eatenAt < start) {
      previous.push(meal);
    }
  }

  const days: DayAverage[] = dateRange(start, rangeDays).map((date) => {
    const dayMeals = byDay.get(localDayKey(date)) ?? [];
    return {
      date,
      fullness: average(fullnessRatings(dayMeals)),
      health: average(dayMeals.map((meal) => meal.health)),
    };
  });

  return { current: summarize(current), previous: summarize(previous), days, start };
}

/** Every month with a meal or snack in it, newest first */
function summarizeMonths(meals: readonly Meal[]): MonthSummary[] {
  const months = new Map<number, Meal[]>();
  for (const meal of meals) {
    const eatenAt = new Date(meal.eatenAt);
    const key = eatenAt.getFullYear() * 12 + eatenAt.getMonth();
    const month = months.get(key);
    if (month) month.push(meal);
    else months.set(key, [meal]);
  }
  return [...months]
    .sort((a, b) => b[0] - a[0])
    .map(([key, monthEaten]) => {
      const meals = monthEaten.flatMap((meal) => (meal.kind === "meal" ? [meal] : []));
      return {
        month: new Date(Math.floor(key / 12), key % 12, 1),
        mealCount: meals.length,
        snackCount: monthEaten.length - meals.length,
        fullnessAverage: average(meals.map((meal) => meal.fullness)),
        // A month listed has something in it, so this is never null
        healthAverage: average(monthEaten.map((meal) => meal.health)) ?? 0,
        bothOnTarget:
          share(meals, (meal) => onFullnessTarget(meal.fullness) && onHealthTarget(meal.health)) ??
          0,
      };
    });
}

export { RANGES, summarizeMonths, summarizeRange };
export type { DayAverage, MonthSummary, PeriodSummary, RangeDays };

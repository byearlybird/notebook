import type { Tx } from "@starlingdb/core";
import {
  absurd,
  Err,
  isRecord,
  Ok,
  parseArray,
  parseCount,
  parseNullable,
  parseOneOf,
  parseString,
} from "@studio/utils";
import type { ParseError, Result } from "@studio/utils";
import { parseMealID } from "../meals/meal-schema";
import type { Meal, PlatesSchema } from "../meals/meal-schema";
import { FULLNESS, HEALTH } from "../meals/scales";

/** Raise `version` for any change an older app couldn't read. */
export type PlatesBackup = {
  readonly format: "plates";
  readonly version: 1;
  readonly meals: readonly Meal[];
};

type SkippedMeal = { readonly id: unknown; readonly error: ParseError };

const MEAL_KINDS = ["meal", "snack"] as const;

function parseRating(
  value: unknown,
  scale: { readonly min: number; readonly max: number },
  label: string,
): Result<number, ParseError> {
  const rating = parseCount(value, label, scale.min);
  if (!rating.ok) return rating;
  return rating.value <= scale.max ? rating : Err({ kind: "invalid", label });
}

function parseTimestamp(value: unknown, label: string): Result<string, ParseError> {
  const text = parseString(value, label);
  if (!text.ok) return text;
  return Number.isNaN(Date.parse(text.value)) ? Err({ kind: "invalid", label }) : text;
}

function parseMeal(value: unknown): Result<Meal, ParseError> {
  if (!isRecord(value)) return Err({ kind: "invalid", label: "meal" });
  const id = parseMealID(value.id);
  if (!id.ok) return id;
  const kind = parseOneOf(MEAL_KINDS, value.kind, "meal kind");
  if (!kind.ok) return kind;
  const name = parseString(value.name, "meal name");
  if (!name.ok) return name;
  const health = parseRating(value.health, HEALTH, "health rating");
  if (!health.ok) return health;
  const eatenAt = parseTimestamp(value.eatenAt, "meal time");
  if (!eatenAt.ok) return eatenAt;
  const icon =
    value.icon === undefined
      ? Ok(null)
      : parseNullable(value.icon, (icon) => parseString(icon, "meal icon"));
  if (!icon.ok) return icon;

  const fields = {
    id: id.value,
    name: name.value,
    health: health.value,
    eatenAt: eatenAt.value,
    icon: icon.value,
  };
  switch (kind.value) {
    case "meal": {
      const fullness = parseRating(value.fullness, FULLNESS, "fullness rating");
      if (!fullness.ok) return fullness;
      return Ok({ ...fields, kind: "meal", fullness: fullness.value });
    }
    case "snack":
      return Ok({ ...fields, kind: "snack" });
    default:
      return absurd(kind.value);
  }
}

/** Each meal is parsed as a restore will read it, so no backup is one its own restore refuses. */
export function backUpPlates(stored: readonly Meal[]): {
  backup: PlatesBackup;
  skipped: SkippedMeal[];
} {
  const meals: Meal[] = [];
  const skipped: SkippedMeal[] = [];
  for (const row of stored) {
    const parsed = parseMeal(row);
    if (parsed.ok) meals.push(parsed.value);
    else skipped.push({ id: row.id, error: parsed.error });
  }
  return { backup: { format: "plates", version: 1, meals }, skipped };
}

export function parsePlatesBackup(value: unknown): Result<PlatesBackup, ParseError> {
  if (!isRecord(value) || value.format !== "plates") {
    return Err({ kind: "invalid", label: "Plates backup" });
  }
  if (value.version !== 1) return Err({ kind: "invalid", label: "Plates backup version" });
  const meals = parseArray(value.meals, parseMeal, "meals");
  if (!meals.ok) return meals;
  return Ok({ format: "plates", version: 1, meals: meals.value });
}

/**
 * Replaces the meals here with the backup's. StarlingDB refuses an ID that was ever deleted, and a
 * restore deletes what is here, so every meal comes back under a new ID.
 */
export function restoreMeals(tx: Tx<PlatesSchema>, meals: readonly Meal[]): void {
  for (const { id } of tx.query("meals")) tx.delete("meals", id);
  for (const { id: _, ...meal } of meals) tx.insert("meals", crypto.randomUUID(), meal);
}

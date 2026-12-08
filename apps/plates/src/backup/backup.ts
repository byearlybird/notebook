import type { Tx } from "@starlingdb/core";
import {
  absurd,
  Err,
  isRecord,
  Ok,
  orThrow,
  parseArray,
  parseCount,
  parseNullable,
  parseOneOf,
  parseString,
} from "@studio/utils";
import type { ParseError, Result } from "@studio/utils";
import { parseMealID } from "../meals/meal-schema";
import type { Meal, MealID, PlatesSchema } from "../meals/meal-schema";
import { FULLNESS, HEALTH } from "../meals/scales";

/**
 * Every meal and snack, as the JSON file Settings exports and imports. Meals
 * keep their stored shape, so a file reads back as it was written. Raise
 * `version` for any change an older app couldn't read.
 */
export type PlatesBackup = {
  readonly format: "plates";
  readonly version: 1;
  readonly meals: readonly Meal[];
};

/** A stored meal an export left out, and why it didn't parse. */
type SkippedMeal = { readonly id: unknown; readonly error: ParseError };

const MEAL_KINDS = ["meal", "snack"] as const;

/** A whole step of a scale. */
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
  // Any string, as the schema allows: a newer version may know more icons.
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

/**
 * A backup of the stored meals, each parsed as an import will read it, so an
 * export never writes a file its own import refuses. A meal that doesn't parse
 * is left out and listed rather than failing the export: one bad record
 * shouldn't stop the rest being saved. The database checks no record against
 * its type, so a stored meal can hold anything.
 */
export function exportPlates(stored: readonly Meal[]): {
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

/** A file's parsed JSON as a backup. A file with any malformed meal is refused whole. */
export function parsePlatesBackup(value: unknown): Result<PlatesBackup, ParseError> {
  if (!isRecord(value) || value.format !== "plates") {
    return Err({ kind: "invalid", label: "Plates export" });
  }
  if (value.version !== 1) return Err({ kind: "invalid", label: "Plates export version" });
  const meals = parseArray(value.meals, parseMeal, "meals");
  if (!meals.ok) return meals;
  return Ok({ format: "plates", version: 1, meals: meals.value });
}

/**
 * The ID an import adds a meal under when its own was deleted here, and the
 * next one when that was deleted too. StarlingDB refuses an ID that was ever
 * deleted, so a meal deleted since the export comes back under one of these.
 * Deriving them from the old ID, rather than drawing a random one, lets a
 * second import of the same file find what the first added.
 */
const importID = (id: MealID, attempt: number): MealID =>
  orThrow(parseMealID(`${id}~imported${attempt === 1 ? "" : attempt}`), "Imported meal ID");

/**
 * Adds the meal unless it's here already, under its own ID or one of its import IDs; whether it
 * added it. It goes under the first of those IDs never used, past each that was deleted.
 */
function addMeal(tx: Tx<PlatesSchema>, { id: ownID, ...meal }: Meal): boolean {
  for (let attempt = 0; ; attempt++) {
    const id = attempt === 0 ? ownID : importID(ownID, attempt);
    const state = tx.state("meals", id);
    switch (state.kind) {
      case "live":
        return false;
      case "absent":
        tx.insert("meals", id, meal);
        return true;
      case "deleted":
        continue;
      default:
        return absurd(state);
    }
  }
}

/**
 * Adds a backup's meals and returns how many it added, for the `importMeals`
 * mutator (`db.ts`), so all of them commit together or none do. A meal already
 * here is left as it is, since this device's copy may hold newer edits:
 * importing a file twice, or this device's own export, adds nothing. A meal
 * deleted since comes back, however often it was imported and deleted before.
 */
export function addMeals(tx: Tx<PlatesSchema>, meals: readonly Meal[]): number {
  let added = 0;
  for (const meal of meals) if (addMeal(tx, meal)) added += 1;
  return added;
}

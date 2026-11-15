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
import type { PlatesSpace, WriteTx } from "../db";
import { parseMealID } from "../meals/meal-schema";
import type { Meal, MealID } from "../meals/meal-schema";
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
 * A backup of every stored meal, each parsed as an import will read it, so an
 * export never writes a file its own import refuses. A meal that doesn't parse
 * is left out and listed rather than failing the export: one bad record
 * shouldn't stop the rest being saved.
 */
export async function exportPlates(
  space: PlatesSpace,
): Promise<{ backup: PlatesBackup; skipped: SkippedMeal[] }> {
  const meals: Meal[] = [];
  const skipped: SkippedMeal[] = [];
  for (const row of await space.query("meals")) {
    const parsed = parseMeal(row);
    if (parsed.ok) meals.push(parsed.value);
    else skipped.push({ id: isRecord(row) ? row.id : undefined, error: parsed.error });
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
 * next one when that was deleted too. Starling refuses an ID that was ever
 * deleted, so a meal deleted since the export comes back under one of these.
 * Deriving them from the old ID, rather than drawing a random one, lets a
 * second import of the same file find what the first added.
 */
const importID = (id: MealID, attempt: number): MealID =>
  orThrow(parseMealID(`${id}~imported${attempt === 1 ? "" : attempt}`), "Imported meal ID");

/**
 * Starling refuses a transaction whose changes take more than 786,404 bytes,
 * so an import commits in batches of at most this many bytes of meals. Each
 * also counts `CHANGE_ALLOWANCE_BYTES` for what its change carries besides
 * the record: its kind, collection and ID.
 */
const BATCH_BYTES = 512 * 1024;
const CHANGE_ALLOWANCE_BYTES = 256;

/** How many deletes fit in one transaction: a delete carries no record, only its allowance. */
const DELETES_PER_BATCH = BATCH_BYTES / CHANGE_ALLOWANCE_BYTES;

const utf8 = new TextEncoder();

/** Splits meals into runs that each fit in one transaction. */
function batches(meals: readonly Meal[]): Meal[][] {
  const runs: Meal[][] = [];
  let run: Meal[] = [];
  let runBytes = 0;
  for (const meal of meals) {
    const bytes = utf8.encode(JSON.stringify(meal)).byteLength + CHANGE_ALLOWANCE_BYTES;
    if (run.length > 0 && runBytes + bytes > BATCH_BYTES) {
      runs.push(run);
      run = [];
      runBytes = 0;
    }
    run.push(meal);
    runBytes += bytes;
  }
  if (run.length > 0) runs.push(run);
  return runs;
}

/**
 * Adds the meal unless it's here already, under its own ID or one of its import IDs; whether it
 * added it. It goes under the first of those IDs never used, past each that was deleted.
 */
async function addMeal(tx: WriteTx, meal: Meal): Promise<boolean> {
  for (let attempt = 0; ; attempt++) {
    const id = attempt === 0 ? meal.id : importID(meal.id, attempt);
    const state = await tx.state("meals", id);
    switch (state.kind) {
      case "live":
        return false;
      case "absent":
        await tx.insert("meals", { ...meal, id });
        return true;
      case "deleted":
        continue;
      default:
        return absurd(state);
    }
  }
}

/**
 * Adds a backup's meals and returns how many it added. A meal already here is
 * left as it is, since this device's copy may hold newer edits: importing a
 * file twice, or this device's own export, adds nothing. A meal deleted since
 * comes back, however often it was imported and deleted before.
 *
 * It commits in batches, so an import that fails partway keeps the batches
 * before it; importing the file again adds the rest.
 */
export async function importPlates(space: PlatesSpace, backup: PlatesBackup): Promise<number> {
  let added = 0;
  for (const batch of batches(backup.meals)) {
    added += await space.transaction(async (tx) => {
      let batchAdded = 0;
      for (const meal of batch) if (await addMeal(tx, meal)) batchAdded += 1;
      return batchAdded;
    });
  }
  return added;
}

/**
 * Deletes every meal as ordinary deletes, so they sync to the account's other
 * devices. The account and its passphrase are untouched. It commits in
 * batches, as a few years of meals is more than one transaction holds, so a
 * failure partway keeps the deletes before it; deleting again removes the rest.
 */
export async function deleteAllMeals(space: PlatesSpace): Promise<void> {
  const ids = (await space.query("meals")).map((meal) => meal.id);
  for (let start = 0; start < ids.length; start += DELETES_PER_BATCH) {
    const batch = ids.slice(start, start + DELETES_PER_BATCH);
    await space.transaction(async (tx) => {
      for (const id of batch) await tx.delete("meals", id);
    });
  }
}

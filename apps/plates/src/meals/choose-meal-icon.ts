import { postToAi } from "@studio/app/ai";
import { Err, isRecord, Ok, parseJSON } from "@studio/utils";
import type { Result } from "@studio/utils";
import type { PlatesSpace } from "../db";
import { isMealIconKey } from "./meal-icons";
import type { MealIconKey } from "./meal-icons";
import type { Meal } from "./meal-schema";

/**
 * The icon an earlier meal of this name got, so a food eaten again needs no
 * request and gets its icon offline. Names differing only in case are one food.
 */
function iconEatenBefore(meals: readonly Meal[], name: string): MealIconKey | undefined {
  const key = name.toLowerCase();
  for (const meal of meals) {
    if (meal.icon == null || meal.name.toLowerCase() !== key) continue;
    if (isMealIconKey(meal.icon)) return meal.icon;
  }
  return undefined;
}

/**
 * The `icon` to save with a meal named `name`, last saved as `savedName` (none
 * for a new meal): nothing for an unchanged name, which keeps its icon; else
 * the icon the name got before, or null to have one picked.
 */
function iconOnSave(
  meals: readonly Meal[],
  name: string,
  savedName: string | undefined,
): MealIconKey | null | undefined {
  if (name === savedName) return undefined;
  return iconEatenBefore(meals, name) ?? null;
}

/** The icon in the ai Worker's reply `{ icon }`, if it is one this version can show. */
function parseIconReply(body: string): Result<MealIconKey, string> {
  const json = parseJSON(body, "icon response");
  if (!json.ok || !isRecord(json.value)) return Err("The ai service's reply wasn't an icon");
  const { icon } = json.value;
  if (typeof icon !== "string" || !isMealIconKey(icon)) {
    return Err("The ai service picked an icon this version doesn't have");
  }
  return Ok(icon);
}

/**
 * A pick takes about half a second. Names are asked about one at a time, so
 * this keeps one stuck request from holding up the rest.
 */
const ICON_REQUEST_TIMEOUT_MS = 15_000;

/**
 * The ai Worker refuses a longer name (`MAX_MEAL_NAME_CHARS` in
 * apps/ai/src/meal-icon.ts), and the sheet doesn't limit one. The start of a
 * name says enough about the dish.
 */
const MAX_NAME_CHARS_SENT = 200;

/** Asks the ai Worker which icon suits a meal's name. Only the name leaves the device. */
async function requestMealIcon(name: string): Promise<Result<MealIconKey, string>> {
  const signal = AbortSignal.timeout(ICON_REQUEST_TIMEOUT_MS);
  const reply = await postToAi("icon", { text: name.slice(0, MAX_NAME_CHARS_SENT) }, signal);
  if (!reply.ok) return reply;
  if (!reply.value.ok) return Err(`The ai service picked no icon (${reply.value.status})`);
  return parseIconReply(reply.value.body);
}

/**
 * The names of meals with no icon yet, each once: names differing only in case
 * are one food, given as first spelled in `meals`.
 */
function namesWithoutIcons(meals: readonly Meal[]): string[] {
  const names = new Map<string, string>();
  for (const meal of meals) {
    const key = meal.name.toLowerCase();
    if (meal.icon == null && !names.has(key)) names.set(key, meal.name);
  }
  return [...names.values()];
}

/**
 * Gives `icon` to every meal of this name that has none. Reads the meals
 * afresh, so one renamed or deleted while the request was out is left alone.
 */
function writeMealIcon(space: PlatesSpace, name: string, icon: MealIconKey): Promise<void> {
  const key = name.toLowerCase();
  return space.transaction(async (tx) => {
    for (const meal of await tx.query("meals")) {
      if (meal.icon != null || meal.name.toLowerCase() !== key) continue;
      await tx.update("meals", meal.id, { icon });
    }
  });
}

/**
 * Picks an icon for each of `names` and writes it to the meals of that name
 * still without one: the icon the name got before, else the ai Worker's pick.
 * One name at a time, so a long history doesn't send hundreds of requests at
 * once. A name with no answer keeps its fork and knife, and the reason is
 * logged. Rejects only if a local write fails.
 */
async function pickMealIcons(
  space: PlatesSpace,
  meals: readonly Meal[],
  names: readonly string[],
): Promise<void> {
  for (const name of names) {
    const known = iconEatenBefore(meals, name);
    const icon = known ? Ok(known) : await requestMealIcon(name);
    if (icon.ok) await writeMealIcon(space, name, icon.value);
    else console.warn(`No icon for a meal: ${icon.error}`);
  }
}

export { iconEatenBefore, iconOnSave, namesWithoutIcons, parseIconReply, pickMealIcons };

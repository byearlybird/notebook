import { postToAi } from "@studio/app/ai";
import { Err, isRecord, Ok, parseJSON } from "@studio/utils";
import type { Result } from "@studio/utils";
import type { PlatesDb } from "../db";
import { isMealIconKey } from "./meal-icons";
import type { MealIconKey } from "./meal-icons";
import type { Meal } from "./meal-schema";

function iconEatenBefore(meals: readonly Meal[], name: string): MealIconKey | undefined {
  const key = name.toLowerCase();
  for (const meal of meals) {
    if (meal.icon == null || meal.name.toLowerCase() !== key) continue;
    if (isMealIconKey(meal.icon)) return meal.icon;
  }
  return undefined;
}

/** Undefined leaves the meal's icon as it is; null has one picked. */
function iconOnSave(
  meals: readonly Meal[],
  name: string,
  savedName: string | undefined,
): MealIconKey | null | undefined {
  if (name === savedName) return undefined;
  return iconEatenBefore(meals, name) ?? null;
}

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
 * A pick takes about half a second. Names are asked about one at a time, so a stuck request would
 * hold up the rest.
 */
const ICON_REQUEST_TIMEOUT_MS = 15_000;

/** The api Worker refuses a longer name (`MAX_MEAL_NAME_CHARS` in apps/api/src/ai/meal-icon.ts). */
const MAX_NAME_CHARS_SENT = 200;

/** Only the name leaves the device. */
async function requestMealIcon(name: string): Promise<Result<MealIconKey, string>> {
  const signal = AbortSignal.timeout(ICON_REQUEST_TIMEOUT_MS);
  const reply = await postToAi("icon", { text: name.slice(0, MAX_NAME_CHARS_SENT) }, signal);
  if (!reply.ok) return reply;
  if (!reply.value.ok) return Err(`The ai service picked no icon (${reply.value.status})`);
  return parseIconReply(reply.value.body);
}

function namesWithoutIcons(meals: readonly Meal[]): string[] {
  const names = new Map<string, string>();
  for (const meal of meals) {
    const key = meal.name.toLowerCase();
    if (meal.icon == null && !names.has(key)) names.set(key, meal.name);
  }
  return [...names.values()];
}

async function pickMealIcons(
  db: PlatesDb,
  meals: readonly Meal[],
  names: readonly string[],
): Promise<void> {
  for (const name of names) {
    const known = iconEatenBefore(meals, name);
    const icon = known ? Ok(known) : await requestMealIcon(name);
    if (icon.ok) await db.mutate.setIcon(name, icon.value);
    else console.warn(`No icon for a meal: ${icon.error}`);
  }
}

export { iconEatenBefore, iconOnSave, namesWithoutIcons, parseIconReply, pickMealIcons };

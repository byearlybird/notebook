import type { ReadTx } from "../db";
import type { Meal } from "./meal-schema";

/** Every meal, newest first. A year of three meals a day is about a thousand small records. */
function readMeals(tx: ReadTx): Promise<Meal[]> {
  return tx.query("meals", { orderBy: { field: "eatenAt", direction: "desc" } });
}

export { readMeals };

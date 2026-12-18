import type { Found } from "@starlingdb/core";
import { defineDatabase } from "@starlingdb/worker";
import type { Handle } from "@starlingdb/worker";
import { orThrow } from "@studio/utils";
import { restoreMeals } from "./backup/backup";
import type { MealIconKey } from "./meals/meal-icons";
import { parseMealID } from "./meals/meal-schema";
import type { Meal, MealID, MealRatings, PlatesSchema, StoredMeal } from "./meals/meal-schema";

const toMeal = ({ id, values }: Found<StoredMeal>): Meal => ({
  ...values,
  id: orThrow(parseMealID(id), "Stored meal ID"),
});

/**
 * Both the page and the database's worker (`db.worker.ts`) load this file, so it imports nothing of
 * React or the page.
 */
const Plates = defineDatabase<PlatesSchema>()({
  queries: {
    meals: (tx) => tx.query("meals", { orderBy: { eatenAt: "desc" } }).map(toMeal),
  },
  mutators: {
    add: (tx, meal: MealRatings) =>
      tx.insert("meals", crypto.randomUUID(), {
        ...meal,
        eatenAt: meal.eatenAt ?? new Date().toISOString(),
      }),
    // An update can't clear a field, so a meal turned into a snack keeps its old fullness in
    // storage. Nothing reads it.
    edit: (tx, id: MealID, meal: MealRatings) => tx.update("meals", id, meal),
    remove: (tx, id: MealID) => tx.delete("meals", id),
    setIcon: (tx, name: string, icon: MealIconKey) => {
      const key = name.toLowerCase();
      for (const { id, values } of tx.query("meals")) {
        if (values.icon != null || values.name.toLowerCase() !== key) continue;
        tx.update("meals", id, { icon });
      }
    },
    restoreMeals,
    addMissing: (tx, meals: readonly Meal[]) => {
      for (const { id, ...meal } of meals) {
        if (tx.state("meals", id).kind === "absent") tx.insert("meals", id, meal);
      }
    },
    removeAll: (tx) => {
      for (const { id } of tx.query("meals")) tx.delete("meals", id);
    },
  },
});

const databases = { plates: Plates };

type PlatesDb = Pick<Handle<typeof Plates>, "query" | "mutate">;

export { databases };
export type { PlatesDb };

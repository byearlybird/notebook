import type { Found } from "@starlingdb/core";
import { defineDatabase } from "@starlingdb/worker";
import type { Handle } from "@starlingdb/worker";
import { orThrow } from "@studio/utils";
import { addMeals } from "./backup/backup";
import type { MealIconKey } from "./meals/meal-icons";
import { parseMealID } from "./meals/meal-schema";
import type { Meal, MealID, MealRatings, PlatesSchema, StoredMeal } from "./meals/meal-schema";

const toMeal = ({ id, values }: Found<StoredMeal>): Meal => ({
  ...values,
  id: orThrow(parseMealID(id), "Stored meal ID"),
});

/**
 * Plates' one database. This file is the page's and the worker's (`db.worker.ts`), so it imports
 * nothing of React or the page. Queries and mutators run in the worker, each mutator as one
 * transaction.
 */
const Plates = defineDatabase<PlatesSchema>()({
  queries: {
    /** Every meal, newest first. A year of three meals a day is about a thousand small records. */
    meals: (tx) => tx.query("meals", { orderBy: { eatenAt: "desc" } }).map(toMeal),
  },
  mutators: {
    add: (tx, meal: MealRatings) =>
      tx.insert("meals", crypto.randomUUID(), {
        ...meal,
        eatenAt: meal.eatenAt ?? new Date().toISOString(),
      }),
    // An update writes only what's given. A meal turned into a snack keeps its old fullness in
    // storage, as an update can't clear a field; nothing reads it, since a snack's type has none.
    edit: (tx, id: MealID, meal: MealRatings) => tx.update("meals", id, meal),
    remove: (tx, id: MealID) => tx.delete("meals", id),
    /** Gives `icon` to every meal of this name that has none, whatever the name's case. */
    setIcon: (tx, name: string, icon: MealIconKey) => {
      const key = name.toLowerCase();
      for (const { id, values } of tx.query("meals")) {
        if (values.icon != null || values.name.toLowerCase() !== key) continue;
        tx.update("meals", id, { icon });
      }
    },
    /** Adds the meals not here already, and returns how many it added (`backup/backup.ts`). */
    importMeals: addMeals,
    removeAll: (tx) => {
      for (const { id } of tx.query("meals")) tx.delete("meals", id);
    },
  },
});

const databases = { plates: Plates };

/** The database as the page calls it: `client.ts` opens it, and tests open one in memory. */
type PlatesDb = Pick<Handle<typeof Plates>, "query" | "mutate">;

export { databases };
export type { PlatesDb };

import type { Tx } from "@byearlybird/starling-db";
import type { DayKey } from "../../utils/date";
import { recordsIn } from "../collections";
import type { Actions } from "../actions";
import type { HabitCollections, HabitIcon, HabitID } from "./habit-schema";

type HabitTx = Tx<HabitCollections>;

const { insert, rows } = recordsIn<HabitCollections>();

/** `name` must already be trimmed and non-empty. */
export const habitMutators = {
  addHabit: (tx: HabitTx, { name, icon }: { name: string; icon: HabitIcon }) =>
    insert(tx, "habits", {
      id: crypto.randomUUID(),
      name,
      icon,
      createdAt: new Date().toISOString(),
    }),

  updateHabit: (tx: HabitTx, id: HabitID, { name, icon }: { name: string; icon: HabitIcon }) =>
    tx.update("habits", id, { name, icon }),

  deleteHabit: (tx: HabitTx, id: HabitID) => {
    for (const completion of rows(tx, "habitCompletions", { where: { habitId: id } })) {
      tx.delete("habitCompletions", completion.id);
    }
    tx.delete("habits", id);
  },

  toggleHabit: (tx: HabitTx, id: HabitID, date: DayKey) => {
    const completions = rows(tx, "habitCompletions", { where: { habitId: id, date } });
    if (completions.length === 0) {
      insert(tx, "habitCompletions", { id: crypto.randomUUID(), habitId: id, date });
      return;
    }
    for (const completion of completions) tx.delete("habitCompletions", completion.id);
  },
};

export type HabitActions = Actions<typeof habitMutators>;

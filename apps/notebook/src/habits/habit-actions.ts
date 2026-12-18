import type { DayKey } from "@studio/utils";
import { insert, rows } from "../records";
import type { NotebookDb } from "../db";
import type { NotebookTx } from "../records";
import { newHabitID } from "./habit-schema";
import type { HabitIcon, HabitID } from "./habit-schema";

type Tx = NotebookTx;

/** `name` must already be trimmed and non-empty. */
export const habitMutators = {
  addHabit: (tx: Tx, { name, icon }: { name: string; icon: HabitIcon }) =>
    insert(tx, "habits", { id: newHabitID(), name, icon, createdAt: new Date().toISOString() }),

  updateHabit: (tx: Tx, id: HabitID, { name, icon }: { name: string; icon: HabitIcon }) =>
    tx.update("habits", id, { name, icon }),

  deleteHabit: (tx: Tx, id: HabitID) => {
    for (const completion of rows(tx, "habitCompletions", { where: { habitId: id } })) {
      tx.delete("habitCompletions", completion.id);
    }
    tx.delete("habits", id);
  },

  toggleHabit: (tx: Tx, id: HabitID, date: DayKey) => {
    const completions = rows(tx, "habitCompletions", { where: { habitId: id, date } });
    if (completions.length === 0) {
      insert(tx, "habitCompletions", { id: crypto.randomUUID(), habitId: id, date });
      return;
    }
    for (const completion of completions) tx.delete("habitCompletions", completion.id);
  },
};

export type HabitActions = Pick<NotebookDb["mutate"], keyof typeof habitMutators>;

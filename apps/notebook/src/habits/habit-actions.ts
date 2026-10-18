import { localDayKey } from "@studio/utils";
import type { NotebookSpace } from "../db.ts";
import { MAX_ACTIVE_HABITS, newHabitID } from "./habit-schema.ts";
import type { HabitIcon, HabitID } from "./habit-schema.ts";

export type HabitActions = {
  /** name must already be trimmed and non-empty. Rejects once MAX_ACTIVE_HABITS are active. */
  addHabit: (habit: { name: string; icon: HabitIcon }) => Promise<void>;
  /**
   * Stops showing the habit except on the days it was done. A habit never done
   * has no history to keep, so it is deleted instead.
   */
  archiveHabit: (id: HabitID) => Promise<void>;
  /** Marks the habit done on date, a `localDayKey`, or undoes it. */
  toggleHabit: (id: HabitID, date: string) => Promise<void>;
};

export function createHabitActions(space: NotebookSpace): HabitActions {
  return {
    addHabit: ({ name, icon }) =>
      space.transaction(async (tx) => {
        // Two devices can each add one before syncing, so more can still end up
        // active; the day header shows them all rather than hiding any.
        const { data: active } = await tx.query("habits", {
          filter: (q) => q.eq("archived", false),
        });
        if (active.length >= MAX_ACTIVE_HABITS) {
          throw new Error(`Only ${MAX_ACTIVE_HABITS} habits can be active at once`);
        }
        const now = new Date();
        await tx.insert("habits", {
          id: newHabitID(),
          name,
          icon,
          createdAt: now.toISOString(),
          createdOn: localDayKey(now),
          archived: false,
        });
      }),

    archiveHabit: (id) =>
      space.transaction(async (tx) => {
        const { data } = await tx.query("habitCompletions", {
          filter: (q) => q.eq("habitId", id),
          limit: 1,
        });
        if (data.length === 0) {
          await tx.delete("habits", id);
          return;
        }
        await tx.update("habits", id, { archived: true });
      }),

    toggleHabit: (id, date) =>
      space.transaction(async (tx) => {
        const { data } = await tx.query("habitCompletions", {
          filter: (q) => q.and(q.eq("habitId", id), q.eq("date", date)),
        });
        if (data.length === 0) {
          await tx.insert("habitCompletions", { id: crypto.randomUUID(), habitId: id, date });
          return;
        }
        for (const completion of data) await tx.delete("habitCompletions", completion.id);
      }),
  };
}

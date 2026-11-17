import type { Transaction } from "@byearlybird/starling-client";
import { localDayKey } from "@studio/utils";
import type { DayKey } from "@studio/utils";
import type { collections, NotebookSpace } from "../db";
import { compareStrings } from "../entries/entry-model";
import { compareHabits, habitAndMerged, mergedTargets, readHabits } from "./habit-queries";
import { habitNameKey, MAX_ACTIVE_HABITS } from "./habit-schema";
import type { Habit, HabitIcon, HabitID } from "./habit-schema";

/**
 * Habit writes. The drawer checks names and the active limit before calling,
 * so the throws here only catch another device's habits having synced in
 * since; `save` reports them.
 */
export type HabitActions = {
  /**
   * name must already be trimmed and non-empty. A habit archived under the same
   * name is restored, taking icon, rather than added again. Rejects a name an
   * active habit has, and once MAX_ACTIVE_HABITS are active.
   */
  addHabit: (habit: { name: string; icon: HabitIcon }) => Promise<void>;
  /** name must already be trimmed and non-empty. Rejects a name another habit has, archived or not. */
  updateHabit: (id: HabitID, changes: { name: string; icon: HabitIcon }) => Promise<void>;
  /**
   * Stops showing the habit except on the days it was done. A habit never done
   * has no history to keep, so it is deleted instead.
   */
  archiveHabit: (id: HabitID) => Promise<void>;
  /** Archives the habit as built (`archivedAs`, `builtOn`), for the Built list, rather than dropped. */
  markHabitBuilt: (id: HabitID) => Promise<void>;
  /** Shows an archived habit every day again, from today. Rejects once MAX_ACTIVE_HABITS are active. */
  restoreHabit: (id: HabitID) => Promise<void>;
  /** Deletes the habit and every day it was done. */
  deleteHabit: (id: HabitID) => Promise<void>;
  /** Marks the habit done on date, or undoes it. */
  toggleHabit: (id: HabitID, date: DayKey) => Promise<void>;
  /**
   * Folds habits that share a name into one (`mergeHabits`), keeping every day
   * each was done: those added before names were one habit, and those two
   * devices added before syncing. Also moves days marked since on a habit
   * merged earlier (`mergedInto`).
   */
  mergeDuplicateHabits: () => Promise<void>;
};

type Tx = Transaction<typeof collections>;

export function createHabitActions(space: NotebookSpace): HabitActions {
  return {
    addHabit: ({ name, icon }) =>
      space.transaction(async (tx) => {
        const habits = await readHabits(tx);
        const sameName = habits.filter((habit) => habitNameKey(habit.name) === habitNameKey(name));
        if (sameName.some((habit) => !habit.archived)) {
          throw new Error(`A habit called ${name} is already active`);
        }
        refuseOverLimit(habits);
        const archived = sameName.toSorted(compareHabits)[0];
        if (archived) {
          await tx.update("habits", archived.id, { icon, ...activeFromToday() });
          return;
        }
        await tx.insert("habits", { name, icon });
      }),

    updateHabit: (id, { name, icon }) =>
      space.transaction(async (tx) => {
        const habits = await readHabits(tx);
        const taken = habits.some(
          (habit) => habit.id !== id && habitNameKey(habit.name) === habitNameKey(name),
        );
        if (taken) throw new Error(`Another habit is called ${name}`);
        await tx.update("habits", id, { name, icon });
      }),

    archiveHabit: (id) =>
      space.transaction(async (tx) => {
        for (const habitId of habitAndMerged(await tx.query("habits"), id)) {
          const done = await tx.query("habitCompletions", { where: { habitId }, limit: 1 });
          if (done.length > 0) {
            await tx.update("habits", id, { archived: true, archivedAs: "dropped" });
            return;
          }
        }
        await deleteWithMerged(tx, id);
      }),

    markHabitBuilt: (id) =>
      space.transaction((tx) =>
        tx.update("habits", id, {
          archived: true,
          archivedAs: "built",
          builtOn: localDayKey(new Date()),
        }),
      ),

    restoreHabit: (id) =>
      space.transaction(async (tx) => {
        refuseOverLimit(await readHabits(tx));
        await tx.update("habits", id, activeFromToday());
      }),

    deleteHabit: (id) => space.transaction((tx) => deleteWithMerged(tx, id)),

    toggleHabit: (id, date) =>
      space.transaction(async (tx) => {
        const completions = [];
        for (const habitId of habitAndMerged(await tx.query("habits"), id)) {
          completions.push(...(await tx.query("habitCompletions", { where: { habitId, date } })));
        }
        if (completions.length === 0) {
          await tx.insert("habitCompletions", { habitId: id, date });
          return;
        }
        for (const completion of completions) await tx.delete("habitCompletions", completion.id);
      }),

    mergeDuplicateHabits: () => space.transaction(mergeDuplicates),
  };
}

function refuseOverLimit(habits: Habit[]): void {
  // Two devices can each add one before syncing, so more can still end up
  // active; the day header shows them all rather than hiding any.
  const active = habits.filter((habit) => !habit.archived);
  if (active.length >= MAX_ACTIVE_HABITS) {
    throw new Error(`Only ${MAX_ACTIVE_HABITS} habits can be active at once`);
  }
}

/** Active again from today, so the days it spent archived don't count as missed. */
function activeFromToday(): Pick<Habit, "archived" | "createdOn"> {
  return { archived: false, createdOn: localDayKey(new Date()) };
}

/**
 * What a group of habits sharing a name becomes: the oldest of them, so every
 * device that merges the same rows keeps the same ID. It is active if any of
 * them is, from the day the earliest active one began and with that one's name
 * and icon, so missed days start there and not when an older, archived copy
 * began. Takes at least one habit.
 */
export function mergeHabits(group: Habit[]): Habit {
  const [kept, ...duplicates] = group.toSorted(compareHabits);
  if (!kept) throw new Error("mergeHabits takes at least one habit");
  if (duplicates.length === 0) return kept;
  // ISO calendar dates have the same lexical and chronological order.
  const [active] = group
    .filter((habit) => !habit.archived)
    .toSorted((left, right) => compareStrings(left.createdOn, right.createdOn));
  if (!active) return kept;
  return {
    ...kept,
    name: active.name,
    icon: active.icon,
    archived: false,
    createdOn: active.createdOn,
  };
}

/** habits in groups of those sharing a name (`habitNameKey`), most of them alone. */
export function groupByName(habits: readonly Habit[]): Habit[][] {
  const byName = new Map<string, Habit[]>();
  for (const habit of habits) {
    const key = habitNameKey(habit.name);
    byName.set(key, [...(byName.get(key) ?? []), habit]);
  }
  return [...byName.values()];
}

/** Deletes the habit, the habits merged into it, and every day any of them was done. */
async function deleteWithMerged(tx: Tx, id: HabitID): Promise<void> {
  for (const habitId of habitAndMerged(await tx.query("habits"), id)) {
    const completions = await tx.query("habitCompletions", { where: { habitId } });
    for (const completion of completions) await tx.delete("habitCompletions", completion.id);
    await tx.delete("habits", habitId);
  }
}

async function mergeDuplicates(tx: Tx): Promise<void> {
  const habits = await tx.query("habits");
  const targets = mergedTargets(habits);
  for (const group of groupByName(habits.filter((habit) => !targets.has(habit.id)))) {
    if (group.length < 2) continue;
    const { id, ...merged } = mergeHabits(group);
    await tx.update("habits", id, merged);
    for (const duplicate of group) {
      if (duplicate.id === id) continue;
      await moveCompletions(tx, duplicate.id, id);
      // Kept rather than deleted (`mergedInto`); archived too, so a version
      // that doesn't know the field shows it only where it was done, nowhere.
      await tx.update("habits", duplicate.id, { mergedInto: id, archived: true });
    }
  }
  // Days marked on a habit merged earlier, by a device the merge hadn't reached
  for (const [from, into] of targets) await moveCompletions(tx, from, into);
}

/** Moves the days from was done onto into, keeping a day both were done once. */
async function moveCompletions(tx: Tx, from: HabitID, into: HabitID): Promise<void> {
  const doneDays = new Set(
    (await tx.query("habitCompletions", { where: { habitId: into } })).map((c) => c.date),
  );
  for (const completion of await tx.query("habitCompletions", { where: { habitId: from } })) {
    if (doneDays.has(completion.date)) {
      await tx.delete("habitCompletions", completion.id);
      continue;
    }
    await tx.update("habitCompletions", completion.id, { habitId: into });
    doneDays.add(completion.date);
  }
}

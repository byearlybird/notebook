import { localDayKey } from "@studio/utils";
import type { DayKey } from "@studio/utils";
import { insert, rows } from "../records";
import type { NotebookDb } from "../db";
import type { NotebookTx } from "../records";
import { compareStrings } from "../entries/entry-model";
import { compareHabits, habitAndMerged, mergedTargets, readHabits } from "./habit-queries";
import { habitNameKey, MAX_ACTIVE_HABITS, newHabitID } from "./habit-schema";
import type { Habit, HabitIcon, HabitID } from "./habit-schema";

type Tx = NotebookTx;

/**
 * Habit writes. The drawer checks names and the active limit before calling,
 * so the throws here only catch another device's habits having synced in
 * since; `save` reports them.
 */
export const habitMutators = {
  /**
   * name must already be trimmed and non-empty. A habit archived under the same
   * name is restored, taking icon, rather than added again. Rejects a name an
   * active habit has, and once MAX_ACTIVE_HABITS are active.
   */
  addHabit: (tx: Tx, { name, icon }: { name: string; icon: HabitIcon }) => {
    const habits = readHabits(tx);
    const sameName = habits.filter((habit) => habitNameKey(habit.name) === habitNameKey(name));
    if (sameName.some((habit) => !habit.archived)) {
      throw new Error(`A habit called ${name} is already active`);
    }
    refuseOverLimit(habits);
    const archived = sameName.toSorted(compareHabits)[0];
    if (archived) {
      tx.update("habits", archived.id, { icon, ...activeFromToday() });
      return;
    }
    insert(tx, "habits", {
      id: newHabitID(),
      name,
      icon,
      createdAt: new Date().toISOString(),
      ...activeFromToday(),
    });
  },

  /** name must already be trimmed and non-empty. Rejects a name another habit has, archived or not. */
  updateHabit: (tx: Tx, id: HabitID, { name, icon }: { name: string; icon: HabitIcon }) => {
    const habits = readHabits(tx);
    const taken = habits.some(
      (habit) => habit.id !== id && habitNameKey(habit.name) === habitNameKey(name),
    );
    if (taken) throw new Error(`Another habit is called ${name}`);
    tx.update("habits", id, { name, icon });
  },

  /**
   * Stops showing the habit except on the days it was done. A habit never done
   * has no history to keep, so it is deleted instead.
   */
  archiveHabit: (tx: Tx, id: HabitID) => {
    for (const habitId of habitAndMerged(rows(tx, "habits"), id)) {
      const done = rows(tx, "habitCompletions", { where: { habitId }, limit: 1 });
      if (done.length > 0) {
        tx.update("habits", id, { archived: true, archivedAs: "dropped" });
        return;
      }
    }
    deleteWithMerged(tx, id);
  },

  /** Archives the habit as built (`archivedAs`, `builtOn`), for the Built list, rather than dropped. */
  markHabitBuilt: (tx: Tx, id: HabitID) =>
    tx.update("habits", id, {
      archived: true,
      archivedAs: "built",
      builtOn: localDayKey(new Date()),
    }),

  /** Shows an archived habit every day again, from today. Rejects once MAX_ACTIVE_HABITS are active. */
  restoreHabit: (tx: Tx, id: HabitID) => {
    refuseOverLimit(readHabits(tx));
    tx.update("habits", id, activeFromToday());
  },

  /** Deletes the habit and every day it was done. */
  deleteHabit: deleteWithMerged,

  toggleHabit: (tx: Tx, id: HabitID, date: DayKey) => {
    const completions = [];
    for (const habitId of habitAndMerged(rows(tx, "habits"), id)) {
      completions.push(...rows(tx, "habitCompletions", { where: { habitId, date } }));
    }
    if (completions.length === 0) {
      insert(tx, "habitCompletions", { id: crypto.randomUUID(), habitId: id, date });
      return;
    }
    for (const completion of completions) tx.delete("habitCompletions", completion.id);
  },

  /**
   * Folds habits that share a name into one (`mergeHabits`), keeping every day
   * each was done: those added before names were one habit, and those two
   * devices added before syncing. Also moves days marked since on a habit
   * merged earlier (`mergedInto`).
   */
  mergeDuplicateHabits: mergeDuplicates,
};

export type HabitActions = Pick<NotebookDb["mutate"], keyof typeof habitMutators>;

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
function deleteWithMerged(tx: Tx, id: HabitID): void {
  for (const habitId of habitAndMerged(rows(tx, "habits"), id)) {
    const completions = rows(tx, "habitCompletions", { where: { habitId } });
    for (const completion of completions) tx.delete("habitCompletions", completion.id);
    tx.delete("habits", habitId);
  }
}

function mergeDuplicates(tx: Tx): void {
  const habits = rows(tx, "habits");
  const targets = mergedTargets(habits);
  for (const group of groupByName(habits.filter((habit) => !targets.has(habit.id)))) {
    if (group.length < 2) continue;
    const { id, ...merged } = mergeHabits(group);
    tx.update("habits", id, merged);
    for (const duplicate of group) {
      if (duplicate.id === id) continue;
      moveCompletions(tx, duplicate.id, id);
      // Kept rather than deleted (`mergedInto`); archived too, so a version
      // that doesn't know the field shows it only where it was done, nowhere.
      tx.update("habits", duplicate.id, { mergedInto: id, archived: true });
    }
  }
  // Days marked on a habit merged earlier, by a device the merge hadn't reached
  for (const [from, into] of targets) moveCompletions(tx, from, into);
}

/** Moves the days from was done onto into, keeping a day both were done once. */
function moveCompletions(tx: Tx, from: HabitID, into: HabitID): void {
  const doneDays = new Set(
    rows(tx, "habitCompletions", { where: { habitId: into } }).map((c) => c.date),
  );
  for (const completion of rows(tx, "habitCompletions", { where: { habitId: from } })) {
    if (doneDays.has(completion.date)) {
      tx.delete("habitCompletions", completion.id);
      continue;
    }
    tx.update("habitCompletions", completion.id, { habitId: into });
    doneDays.add(completion.date);
  }
}

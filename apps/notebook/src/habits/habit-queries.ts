import type { ReadTransaction } from "@byearlybird/starling-client";
import type { DayKey, DaySpan } from "@studio/utils";
import type { collections } from "../db";
import { compareStrings } from "../entries/entry-model";
import type { Habit, HabitCompletion, HabitID } from "./habit-schema";

/**
 * A habit as one day shows it. due: the habit was active that day, so not
 * doing it counts as missed. A day the habit is shown on is done, due or both.
 */
export type DayHabit = { habit: Habit; done: boolean; due: boolean };

export type HabitRows = { habits: Habit[]; completions: HabitCompletion[] };

/** Oldest first, so a new habit joins the end of the row. */
export function compareHabits(left: Habit, right: Habit): number {
  if (left.createdAt !== right.createdAt) return left.createdAt < right.createdAt ? -1 : 1;
  return compareStrings(left.id, right.id);
}

/**
 * The habits each day shows, keyed by day, and whether each was done: every
 * active habit on or after the day it last became active (`createdOn`), and
 * any habit done that day. So the days a restored habit spent archived show
 * only where it was done, never as missed.
 */
export function habitsByDay(
  { habits, completions }: HabitRows,
  dayKeys: DayKey[],
): Map<DayKey, DayHabit[]> {
  const doneOn = new Map<DayKey, Set<HabitID>>();
  for (const { habitId, date } of completions) {
    const done = doneOn.get(date);
    if (done) done.add(habitId);
    else doneOn.set(date, new Set([habitId]));
  }
  const ordered = habits.toSorted(compareHabits);
  const byDay = new Map<DayKey, DayHabit[]>();
  for (const dayKey of dayKeys) {
    // ISO calendar dates have the same lexical and chronological order.
    const doneIds = doneOn.get(dayKey) ?? new Set<HabitID>();
    const shown: DayHabit[] = [];
    for (const habit of ordered) {
      const done = doneIds.has(habit.id);
      const due = !habit.archived && habit.createdOn <= dayKey;
      if (done || due) shown.push({ habit, done, due });
    }
    byDay.set(dayKey, shown);
  }
  return byDay;
}

type Tx = ReadTransaction<typeof collections>;

/** A habit as the drawer lists it: how many days it was done, and the last of them. */
export type HabitSummary = { habit: Habit; doneDays: number; lastDoneOn: DayKey | undefined };

/** Every habit, oldest first, with its days done. Two completions of one day count once. */
export function summarizeHabits({ habits, completions }: HabitRows): HabitSummary[] {
  const daysDone = new Map<HabitID, Set<DayKey>>();
  for (const { habitId, date } of completions) {
    const days = daysDone.get(habitId);
    if (days) days.add(date);
    else daysDone.set(habitId, new Set([date]));
  }
  return habits.toSorted(compareHabits).map((habit) => {
    const days = [...(daysDone.get(habit.id) ?? [])];
    // ISO calendar dates have the same lexical and chronological order.
    const lastDoneOn = days.toSorted().at(-1);
    return { habit, doneDays: days.length, lastDoneOn };
  });
}

/** Every habit and every completion, for `summarizeHabits`. */
export async function readAllHabitRows(tx: Tx): Promise<HabitRows> {
  return shownRows(await tx.query("habits"), await tx.query("habitCompletions"));
}

/** Every habit, and the completions on the days of span. */
export async function readHabitRows(tx: Tx, span: DaySpan | undefined): Promise<HabitRows> {
  return shownRows(
    await tx.query("habits"),
    span
      ? await tx.query("habitCompletions", {
          where: { date: { gte: span.first, lte: span.last } },
          orderBy: { field: "date" },
        })
      : [],
  );
}

/** The habits shown and kept to, leaving out those merged into another. */
export async function readHabits(tx: Tx): Promise<Habit[]> {
  const habits = await tx.query("habits");
  const targets = mergedTargets(habits);
  return habits.filter((habit) => !targets.has(habit.id));
}

/**
 * The habit and those merged into it, whose days show as its own: anything
 * that reads or changes a habit's days reads or changes theirs too.
 */
export function habitAndMerged(habits: readonly Habit[], id: HabitID): HabitID[] {
  const merged = [...mergedTargets(habits)].filter(([, into]) => into === id);
  return [id, ...merged.map(([from]) => from)];
}

/**
 * Each merged habit's ID, to the habit it became in the end. Merges two devices
 * made apart can chain, one into another that was merged in turn. A habit whose
 * end is gone, deleted on a device the merge hadn't reached, is left out, so it
 * shows again as the archived habit it is rather than hiding its days.
 */
export function mergedTargets(habits: readonly Habit[]): Map<HabitID, HabitID> {
  const byId = new Map(habits.map((habit) => [habit.id, habit]));
  const into = new Map<HabitID, HabitID>();
  for (const habit of habits) if (habit.mergedInto) into.set(habit.id, habit.mergedInto);
  const targets = new Map<HabitID, HabitID>();
  for (const [id, first] of into) {
    const seen = new Set([id]);
    let target = first;
    // seen stops at a cycle, which no merge makes but synced rows could still hold
    for (let next = into.get(target); next && !seen.has(target); next = into.get(target)) {
      seen.add(target);
      target = next;
    }
    const end = byId.get(target);
    if (end && end.mergedInto === undefined) targets.set(id, target);
  }
  return targets;
}

function shownRows(habits: Habit[], completions: HabitCompletion[]): HabitRows {
  const targets = mergedTargets(habits);
  return {
    habits: habits.filter((habit) => !targets.has(habit.id)),
    // A day marked on a merged habit, on a device the merge hadn't reached,
    // shows on the habit it became until the merge on open moves it there.
    // So actions on a habit's days take in those merged into it (`habitAndMerged`).
    completions: completions.map((completion) => {
      const habitId = targets.get(completion.habitId);
      return habitId ? { ...completion, habitId } : completion;
    }),
  };
}

import { afterEach, beforeEach, expect, test } from "vite-plus/test";
import type { DayKey } from "@studio/utils";
import type { NotebookSpace } from "../src/db";
import { createHabitActions } from "../src/habits/habit-actions";
import type { HabitActions } from "../src/habits/habit-actions";
import { habitWeeks } from "../src/habits/habit-lanes";
import { habitsByDay } from "../src/habits/habit-queries";
import { newHabitID } from "../src/habits/habit-schema";
import type { Habit, HabitCompletion } from "../src/habits/habit-schema";
import { dayKey, openTestNotebook } from "../src/testing";

let space: NotebookSpace;
let habitActions: HabitActions;

beforeEach(async () => {
  space = await openTestNotebook();
  habitActions = createHabitActions(space);
});

afterEach(() => space.close());

async function onlyHabit(): Promise<Habit> {
  const habits = await space.query("habits");
  expect(habits).toHaveLength(1);
  return habits[0]!;
}

async function completions(): Promise<HabitCompletion[]> {
  return await space.query("habitCompletions");
}

function habit(name: string, createdOn: DayKey, archived = false): Habit {
  return {
    id: newHabitID(),
    name,
    icon: "book",
    createdAt: `${createdOn}T12:00:00.000Z`,
    createdOn,
    archived,
  };
}

test("a habit shows from the day it was created, oldest habit first", () => {
  const read = habitsByDay(
    {
      habits: [habit("late", dayKey("2026-10-15")), habit("early", dayKey("2026-10-10"))],
      completions: [],
    },
    [dayKey("2026-10-09"), dayKey("2026-10-10"), dayKey("2026-10-15")],
  );

  const shown = (day: DayKey) => read.get(day)?.map((dayHabit) => dayHabit.habit.name);
  expect(shown(dayKey("2026-10-09"))).toEqual([]);
  expect(shown(dayKey("2026-10-10"))).toEqual(["early"]);
  expect(shown(dayKey("2026-10-15"))).toEqual(["early", "late"]);
});

test("a day is done while any completion for it exists, and only that day", () => {
  const reading = habit("read", dayKey("2026-10-01"));
  const read = habitsByDay(
    {
      habits: [reading],
      completions: [
        { id: "a", habitId: reading.id, date: dayKey("2026-10-02") },
        // A second device marked the same day before syncing.
        { id: "b", habitId: reading.id, date: dayKey("2026-10-02") },
      ],
    },
    [dayKey("2026-10-02"), dayKey("2026-10-03")],
  );

  expect(read.get(dayKey("2026-10-02"))?.[0]?.done).toBe(true);
  expect(read.get(dayKey("2026-10-03"))?.[0]?.done).toBe(false);
});

test("toggling marks a day done, then undoes it, and can mark it again", async () => {
  await habitActions.addHabit({ name: "Read", icon: "book" });
  const { id } = await onlyHabit();

  await habitActions.toggleHabit(id, dayKey("2026-10-18"));
  expect(await completions()).toMatchObject([{ habitId: id, date: dayKey("2026-10-18") }]);

  await habitActions.toggleHabit(id, dayKey("2026-10-18"));
  expect(await completions()).toEqual([]);

  // Deleted IDs can't be reused, so marking the day again must not reuse the first row's.
  await habitActions.toggleHabit(id, dayKey("2026-10-18"));
  expect(await completions()).toHaveLength(1);
});

test("undoing a day removes every completion for it, as when two devices both marked it", async () => {
  await habitActions.addHabit({ name: "Read", icon: "book" });
  const { id } = await onlyHabit();
  await space.transaction(async (tx) => {
    await tx.insert("habitCompletions", { id: "a", habitId: id, date: dayKey("2026-10-18") });
    await tx.insert("habitCompletions", { id: "b", habitId: id, date: dayKey("2026-10-18") });
    await tx.insert("habitCompletions", { id: "c", habitId: id, date: dayKey("2026-10-17") });
  });

  await habitActions.toggleHabit(id, dayKey("2026-10-18"));

  expect((await completions()).map((row) => row.id)).toEqual(["c"]);
});

test("an archived habit shows only on the days it was done", () => {
  const reading = habit("read", dayKey("2026-10-01"), true);
  const read = habitsByDay(
    {
      habits: [reading],
      completions: [
        { id: "a", habitId: reading.id, date: dayKey("2026-10-02") },
        { id: "b", habitId: reading.id, date: dayKey("2026-10-04") },
      ],
    },
    [dayKey("2026-10-02"), dayKey("2026-10-03"), dayKey("2026-10-04")],
  );

  expect(read.get(dayKey("2026-10-02"))).toEqual([{ habit: reading, done: true }]);
  expect(read.get(dayKey("2026-10-03"))).toEqual([]);
  expect(read.get(dayKey("2026-10-04"))).toEqual([{ habit: reading, done: true }]);
});

test("archiving keeps a habit that was done, with its days, and deletes one that never was", async () => {
  await habitActions.addHabit({ name: "Read", icon: "book" });
  await habitActions.addHabit({ name: "Run", icon: "book" });
  // Queries return records by ID, which is random, so find each by name.
  const habits = await space.query("habits");
  const read = habits.find((habit) => habit.name === "Read");
  const run = habits.find((habit) => habit.name === "Run");
  if (!read || !run) throw new Error("Habits weren't added");
  await habitActions.toggleHabit(read.id, dayKey("2026-10-01"));

  await habitActions.archiveHabit(read.id);
  await habitActions.archiveHabit(run.id);

  expect(await onlyHabit()).toMatchObject({ name: "Read", archived: true });
  expect(await completions()).toHaveLength(1);
});

test("a fourth active habit is refused, and archiving one makes room", async () => {
  for (const name of ["Read", "Run", "Walk"]) await habitActions.addHabit({ name, icon: "book" });

  await expect(habitActions.addHabit({ name: "Write", icon: "write" })).rejects.toThrow(
    "Only 3 habits can be active at once",
  );

  const [first] = await space.query("habits");
  await habitActions.toggleHabit(first!.id, dayKey("2026-10-01"));
  await habitActions.archiveHabit(first!.id);
  await habitActions.addHabit({ name: "Write", icon: "write" });
  expect(await space.query("habits")).toHaveLength(4);
});

// Thursday; its week runs from Sunday the 18th to Saturday the 24th.
const thursday = new Date(2026, 9, 22);
const sunday = new Date(2026, 9, 18);
const weekDays = [
  dayKey("2026-10-18"),
  dayKey("2026-10-19"),
  dayKey("2026-10-20"),
  dayKey("2026-10-21"),
  dayKey("2026-10-22"),
  dayKey("2026-10-23"),
  dayKey("2026-10-24"),
];

test("a lane marks each day done or missed from the day its habit began until today", () => {
  const reading = habit("read", dayKey("2026-10-19"));
  const byDay = habitsByDay(
    {
      habits: [reading],
      completions: [
        { id: "a", habitId: reading.id, date: dayKey("2026-10-20") },
        { id: "b", habitId: reading.id, date: dayKey("2026-10-22") },
      ],
    },
    weekDays,
  );

  const [lane] = habitWeeks(byDay, [sunday], thursday)[0]?.lanes ?? [];
  expect(lane?.days.map((day) => day.state)).toEqual([
    "none",
    "missed",
    "done",
    "missed",
    "done",
    "none",
    "none",
  ]);
  expect(lane).toMatchObject({ doneCount: 2, dueCount: 4 });
});

test("a day marked ahead of time still shows its stamp", () => {
  const reading = habit("read", dayKey("2026-10-01"));
  const byDay = habitsByDay(
    {
      habits: [reading],
      completions: [{ id: "a", habitId: reading.id, date: dayKey("2026-10-24") }],
    },
    weekDays,
  );

  const [lane] = habitWeeks(byDay, [sunday], thursday)[0]?.lanes ?? [];
  expect(lane?.days.at(-1)?.state).toBe("done");
});

test("an archived habit has a lane only in weeks it was done", () => {
  const old = habit("old", dayKey("2026-09-01"), true);
  const lastWeek = new Date(2026, 9, 11);
  const byDay = habitsByDay(
    { habits: [old], completions: [{ id: "a", habitId: old.id, date: dayKey("2026-10-12") }] },
    [dayKey("2026-10-11"), dayKey("2026-10-12"), dayKey("2026-10-13"), ...weekDays],
  );

  const [current, previous] = habitWeeks(byDay, [sunday, lastWeek], thursday);
  expect(current?.lanes).toEqual([]);
  expect(previous?.lanes.map((lane) => lane.habit.name)).toEqual(["old"]);
});

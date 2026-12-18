import { dateRange, localDayKey } from "@studio/utils";
import { afterEach, beforeEach, expect, test } from "vite-plus/test";
import type { HabitActions } from "../src/habits/habit-actions";
import { doneByWeek, habitStrips } from "../src/habits/habit-chart";
import { habitWeeks } from "../src/habits/habit-lanes";
import { habitsByDay, readHabits } from "../src/habits/habit-queries";
import { newHabitID } from "../src/habits/habit-schema";
import type { Habit, HabitCompletion } from "../src/habits/habit-schema";
import { insert } from "../src/records";
import { dayKey, notebookActions, openTestNotebook } from "./testing";
import type { TestNotebook } from "./testing";

let space: TestNotebook;
let habitActions: HabitActions;

beforeEach(async () => {
  space = await openTestNotebook();
  habitActions = notebookActions(space);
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

function habit(name: string, createdAt: string): Habit {
  return { id: newHabitID(), name, icon: "book", createdAt };
}

test("every habit shows on every day, oldest first, done only on the days it was done", () => {
  const late = habit("late", "2026-10-15T12:00:00.000Z");
  const early = habit("early", "2026-10-10T12:00:00.000Z");
  const read = habitsByDay(
    {
      habits: [early, late],
      completions: [
        { id: "a", habitId: late.id, date: dayKey("2026-10-02") },
        { id: "b", habitId: late.id, date: dayKey("2026-10-02") },
      ],
    },
    [dayKey("2026-10-02"), dayKey("2026-10-03")],
  );

  expect(read.get(dayKey("2026-10-02"))).toEqual([
    { habit: early, done: false },
    { habit: late, done: true },
  ]);
  expect(read.get(dayKey("2026-10-03"))).toEqual([
    { habit: early, done: false },
    { habit: late, done: false },
  ]);
});

test("a strip has a day for every date, and its weeks count days with none done as zero", () => {
  const read = habit("read", "2026-10-10T12:00:00.000Z");
  const run = habit("run", "2026-10-15T12:00:00.000Z");
  // Two weeks from a Monday.
  const dates = dateRange(new Date(2026, 9, 5), 14);
  const byDay = habitsByDay(
    {
      habits: [read, run],
      completions: [
        { id: "a", habitId: read.id, date: dayKey("2026-10-05") },
        { id: "b", habitId: read.id, date: dayKey("2026-10-11") },
        { id: "c", habitId: run.id, date: dayKey("2026-10-12") },
      ],
    },
    dates.map(localDayKey),
  );

  const strips = habitStrips(byDay, dates);

  expect(strips.map((strip) => [strip.habit.name, strip.days.length, strip.doneCount])).toEqual([
    ["read", 14, 2],
    ["run", 14, 1],
  ]);
  expect(strips.map((strip) => doneByWeek(strip.days))).toEqual([
    [2, 0],
    [0, 1],
  ]);
});

test("toggling marks a day done, then undoes it, and can mark it again", async () => {
  await habitActions.addHabit({ name: "Read", icon: "book" });
  const { id } = await onlyHabit();

  await habitActions.toggleHabit(id, dayKey("2026-10-18"));
  expect(await completions()).toMatchObject([{ habitId: id, date: dayKey("2026-10-18") }]);

  await habitActions.toggleHabit(id, dayKey("2026-10-18"));
  expect(await completions()).toEqual([]);

  await habitActions.toggleHabit(id, dayKey("2026-10-18"));
  expect(await completions()).toHaveLength(1);
});

test("undoing a day removes every completion for it, as when two devices both marked it", async () => {
  await habitActions.addHabit({ name: "Read", icon: "book" });
  const { id } = await onlyHabit();
  await space.transaction((tx) => {
    insert(tx, "habitCompletions", { id: "a", habitId: id, date: dayKey("2026-10-18") });
    insert(tx, "habitCompletions", { id: "b", habitId: id, date: dayKey("2026-10-18") });
    insert(tx, "habitCompletions", { id: "c", habitId: id, date: dayKey("2026-10-17") });
  });

  await habitActions.toggleHabit(id, dayKey("2026-10-18"));

  expect((await completions()).map((row) => row.id)).toEqual(["c"]);
});

test("two habits can share a name", async () => {
  await habitActions.addHabit({ name: "Read", icon: "book" });
  await habitActions.addHabit({ name: "read", icon: "write" });

  expect((await space.query("habits")).map((row) => row.name).toSorted()).toEqual(["Read", "read"]);
});

test("deleting a habit removes its days too", async () => {
  await habitActions.addHabit({ name: "Read", icon: "book" });
  const { id } = await onlyHabit();
  await habitActions.toggleHabit(id, dayKey("2026-10-18"));

  await habitActions.deleteHabit(id);

  expect(await space.query("habits")).toEqual([]);
  expect(await completions()).toEqual([]);
});

test("a habit archived by an earlier version shows like any other", async () => {
  await space.transaction((tx) =>
    insert(tx, "habits", {
      ...habit("Floss", "2026-10-01T12:00:00.000Z"),
      ...{ createdOn: "2026-10-01", archived: true },
    }),
  );

  expect((await space.transaction(readHabits)).map((row) => row.name)).toEqual(["Floss"]);
});

test("a week has a lane for each habit done in it, counting its days", () => {
  const reading = habit("read", "2026-10-01T12:00:00.000Z");
  const running = habit("run", "2026-10-02T12:00:00.000Z");
  const monday = new Date(2026, 9, 19);
  const days = Array.from({ length: 7 }, (_, offset) => dayKey(`2026-10-${19 + offset}`));
  const byDay = habitsByDay(
    {
      habits: [reading, running],
      completions: [
        { id: "a", habitId: reading.id, date: dayKey("2026-10-20") },
        { id: "b", habitId: reading.id, date: dayKey("2026-10-25") },
        { id: "c", habitId: reading.id, date: dayKey("2026-10-26") },
      ],
    },
    [...days, dayKey("2026-10-26")],
  );

  expect(habitWeeks(byDay, [monday])).toEqual([
    { start: monday, lanes: [{ habit: reading, doneCount: 2 }] },
  ]);
});

test("a week's lanes list the oldest habit first, whichever was done first", () => {
  const reading = habit("read", "2026-10-01T12:00:00.000Z");
  const running = habit("run", "2026-10-02T12:00:00.000Z");
  const monday = new Date(2026, 9, 19);
  const byDay = habitsByDay(
    {
      habits: [reading, running],
      completions: [
        { id: "a", habitId: running.id, date: dayKey("2026-10-19") },
        { id: "b", habitId: reading.id, date: dayKey("2026-10-20") },
      ],
    },
    Array.from({ length: 7 }, (_, offset) => dayKey(`2026-10-${19 + offset}`)),
  );

  const lanes = habitWeeks(byDay, [monday])[0]?.lanes.map((lane) => lane.habit.name);
  expect(lanes).toEqual(["read", "run"]);
});

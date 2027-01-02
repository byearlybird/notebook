import { afterEach, beforeEach, expect, test } from "bun:test";
import { dateRange, localDayKey } from "../src/utils/date";
import type { HabitActions } from "../src/libs/habits/habit-actions";
import { doneByWeek, habitStrips } from "../src/libs/habits/habit-chart";
import { habitWeeks } from "../src/libs/habits/habit-lanes";
import { habitsByDay, readHabitRows } from "../src/libs/habits/habit-queries";
import type { Habit } from "../src/libs/habits/habit-schema";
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

function habit(name: string, createdAt: string): Habit {
  return { id: crypto.randomUUID(), name, icon: "book", createdAt };
}

test("every habit shows on every day, oldest first, done only on the days it was done", async () => {
  const late = habit("late", "2026-10-15T12:00:00.000Z");
  const early = habit("early", "2026-10-10T12:00:00.000Z");
  await space.insert("habits", late);
  await space.insert("habits", early);
  await space.insert("habitCompletions", { id: "a", habitId: late.id, date: dayKey("2026-10-02") });
  await space.insert("habitCompletions", { id: "b", habitId: late.id, date: dayKey("2026-10-02") });
  const days = { first: dayKey("2026-10-02"), last: dayKey("2026-10-03") };

  const read = habitsByDay(await space.transaction((tx) => readHabitRows(tx, days)), [
    days.first,
    days.last,
  ]);

  expect(read.get(days.first)).toEqual([
    { habit: early, done: false },
    { habit: late, done: true },
  ]);
  expect(read.get(days.last)).toEqual([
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
  expect(await space.query("habitCompletions")).toMatchObject([
    { habitId: id, date: dayKey("2026-10-18") },
  ]);

  await habitActions.toggleHabit(id, dayKey("2026-10-18"));
  expect(await space.query("habitCompletions")).toEqual([]);

  await habitActions.toggleHabit(id, dayKey("2026-10-18"));
  expect(await space.query("habitCompletions")).toHaveLength(1);
});

test("undoing a day removes every completion for it, as when two devices both marked it", async () => {
  await habitActions.addHabit({ name: "Read", icon: "book" });
  const { id } = await onlyHabit();
  await space.insert("habitCompletions", { id: "a", habitId: id, date: dayKey("2026-10-18") });
  await space.insert("habitCompletions", { id: "b", habitId: id, date: dayKey("2026-10-18") });
  await space.insert("habitCompletions", { id: "c", habitId: id, date: dayKey("2026-10-17") });

  await habitActions.toggleHabit(id, dayKey("2026-10-18"));

  expect((await space.query("habitCompletions")).map((row) => row.id)).toEqual(["c"]);
});

test("deleting a habit removes its days too", async () => {
  await habitActions.addHabit({ name: "Read", icon: "book" });
  const { id } = await onlyHabit();
  await habitActions.toggleHabit(id, dayKey("2026-10-18"));

  await habitActions.deleteHabit(id);

  expect(await space.query("habits")).toEqual([]);
  expect(await space.query("habitCompletions")).toEqual([]);
});

test("a week has a lane for each habit done in it, in the habits' order, counting its days", () => {
  const reading = habit("read", "2026-10-01T12:00:00.000Z");
  const running = habit("run", "2026-10-02T12:00:00.000Z");
  const resting = habit("rest", "2026-10-03T12:00:00.000Z");
  const monday = new Date(2026, 9, 19);
  const days = Array.from({ length: 7 }, (_, offset) => dayKey(`2026-10-${19 + offset}`));
  const byDay = habitsByDay(
    {
      habits: [reading, running, resting],
      completions: [
        { id: "a", habitId: running.id, date: dayKey("2026-10-19") },
        { id: "b", habitId: reading.id, date: dayKey("2026-10-20") },
        { id: "c", habitId: reading.id, date: dayKey("2026-10-25") },
        { id: "d", habitId: reading.id, date: dayKey("2026-10-26") },
      ],
    },
    [...days, dayKey("2026-10-26")],
  );

  expect(habitWeeks(byDay, [monday])).toEqual(
    new Map([
      [
        dayKey("2026-10-19"),
        [
          { habit: reading, doneCount: 2 },
          { habit: running, doneCount: 1 },
        ],
      ],
    ]),
  );
});

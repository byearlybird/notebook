import { httpRelay } from "@byearlybird/starling-client";
import { memoryStorage, openSpace } from "@byearlybird/starling-client/testing";
import { afterEach, beforeEach, expect, test } from "vite-plus/test";
import { collections, type NotebookSpace } from "../src/db.ts";
import { createHabitActions, type HabitActions } from "../src/habits/habit-actions.ts";
import { habitsByDay } from "../src/habits/habit-queries.ts";
import { newHabitID, type Habit, type HabitCompletion } from "../src/habits/habit-schema.ts";

let space: NotebookSpace;
let habitActions: HabitActions;

// Each test gets fresh in-memory data that never syncs.
beforeEach(async () => {
  space = await openSpace({
    storage: memoryStorage(),
    relay: httpRelay({ url: "http://localhost/relay/" }),
    collections,
  });
  habitActions = createHabitActions(space);
});

afterEach(() => space.close());

async function onlyHabit(): Promise<Habit> {
  const { data } = await space.query("habits");
  expect(data).toHaveLength(1);
  return data[0];
}

async function completions(): Promise<HabitCompletion[]> {
  return (await space.query("habitCompletions")).data;
}

function habit(name: string, createdOn: string, archived = false): Habit {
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
    { habits: [habit("late", "2026-10-15"), habit("early", "2026-10-10")], completions: [] },
    ["2026-10-09", "2026-10-10", "2026-10-15"],
  );

  const shown = (day: string) => read.get(day)?.map((dayHabit) => dayHabit.habit.name);
  expect(shown("2026-10-09")).toEqual([]);
  expect(shown("2026-10-10")).toEqual(["early"]);
  expect(shown("2026-10-15")).toEqual(["early", "late"]);
});

test("a day is done while any completion for it exists, and only that day", () => {
  const reading = habit("read", "2026-10-01");
  const read = habitsByDay(
    {
      habits: [reading],
      completions: [
        { id: "a", habitId: reading.id, date: "2026-10-02" },
        // A second device marked the same day before syncing.
        { id: "b", habitId: reading.id, date: "2026-10-02" },
      ],
    },
    ["2026-10-02", "2026-10-03"],
  );

  expect(read.get("2026-10-02")?.[0]?.done).toBe(true);
  expect(read.get("2026-10-03")?.[0]?.done).toBe(false);
});

test("toggling marks a day done, then undoes it, and can mark it again", async () => {
  await habitActions.addHabit({ name: "Read", icon: "book" });
  const { id } = await onlyHabit();

  await habitActions.toggleHabit(id, "2026-10-18");
  expect(await completions()).toMatchObject([{ habitId: id, date: "2026-10-18" }]);

  await habitActions.toggleHabit(id, "2026-10-18");
  expect(await completions()).toEqual([]);

  // Deleted IDs can't be reused, so marking the day again must not reuse the first row's.
  await habitActions.toggleHabit(id, "2026-10-18");
  expect(await completions()).toHaveLength(1);
});

test("undoing a day removes every completion for it, as when two devices both marked it", async () => {
  await habitActions.addHabit({ name: "Read", icon: "book" });
  const { id } = await onlyHabit();
  await space.transaction(async (tx) => {
    await tx.insert("habitCompletions", { id: "a", habitId: id, date: "2026-10-18" });
    await tx.insert("habitCompletions", { id: "b", habitId: id, date: "2026-10-18" });
    await tx.insert("habitCompletions", { id: "c", habitId: id, date: "2026-10-17" });
  });

  await habitActions.toggleHabit(id, "2026-10-18");

  expect((await completions()).map((row) => row.id)).toEqual(["c"]);
});

test("an archived habit shows only on the days it was done", () => {
  const reading = habit("read", "2026-10-01", true);
  const read = habitsByDay(
    {
      habits: [reading],
      completions: [
        { id: "a", habitId: reading.id, date: "2026-10-02" },
        { id: "b", habitId: reading.id, date: "2026-10-04" },
      ],
    },
    ["2026-10-02", "2026-10-03", "2026-10-04"],
  );

  expect(read.get("2026-10-02")).toEqual([{ habit: reading, done: true }]);
  expect(read.get("2026-10-03")).toEqual([]);
  expect(read.get("2026-10-04")).toEqual([{ habit: reading, done: true }]);
});

test("archiving a habit that was done keeps it and the days it was done", async () => {
  await habitActions.addHabit({ name: "Read", icon: "book" });
  const { id } = await onlyHabit();
  await habitActions.toggleHabit(id, "2026-10-01");

  await habitActions.archiveHabit(id);

  expect((await onlyHabit()).archived).toBe(true);
  expect(await completions()).toHaveLength(1);
});

test("archiving a habit that was never done deletes it", async () => {
  await habitActions.addHabit({ name: "Read", icon: "book" });
  const { id } = await onlyHabit();

  await habitActions.archiveHabit(id);

  expect((await space.query("habits")).data).toEqual([]);
});

test("a fourth active habit is refused, and archiving one makes room", async () => {
  for (const name of ["Read", "Run", "Walk"]) await habitActions.addHabit({ name, icon: "book" });

  await expect(habitActions.addHabit({ name: "Write", icon: "write" })).rejects.toThrow(
    "Only 3 habits can be active at once",
  );

  const [first] = (await space.query("habits")).data;
  await habitActions.toggleHabit(first.id, "2026-10-01");
  await habitActions.archiveHabit(first.id);
  await habitActions.addHabit({ name: "Write", icon: "write" });
  expect((await space.query("habits")).data).toHaveLength(4);
});

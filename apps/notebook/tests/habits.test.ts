import { afterEach, beforeEach, expect, test } from "vite-plus/test";
import { localDayKey } from "@studio/utils";
import type { DayKey } from "@studio/utils";
import { mergeHabits } from "../src/habits/habit-actions";
import type { HabitActions } from "../src/habits/habit-actions";
import { habitWeeks, laneCount } from "../src/habits/habit-lanes";
import { isBuilt } from "../src/habits/habit-progress";
import { habitsByDay, readAllHabitRows } from "../src/habits/habit-queries";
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
  await space.transaction((tx) => {
    insert(tx, "habitCompletions", { id: "a", habitId: id, date: dayKey("2026-10-18") });
    insert(tx, "habitCompletions", { id: "b", habitId: id, date: dayKey("2026-10-18") });
    insert(tx, "habitCompletions", { id: "c", habitId: id, date: dayKey("2026-10-17") });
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

  expect(read.get(dayKey("2026-10-02"))).toEqual([{ habit: reading, done: true, due: false }]);
  expect(read.get(dayKey("2026-10-03"))).toEqual([]);
  expect(read.get(dayKey("2026-10-04"))).toEqual([{ habit: reading, done: true, due: false }]);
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

// Restoring sets createdOn to the day it came back, so the archived stretch
// before it reads as days the habit wasn't kept, not days it was missed.
test("a restored habit shows no missed days while it was archived", () => {
  const reading = habit("read", dayKey("2026-10-20"));
  const lastWeek = new Date(2026, 9, 11);
  const byDay = habitsByDay(
    {
      habits: [reading],
      completions: [
        // Done before it was archived, and once after it came back.
        { id: "a", habitId: reading.id, date: dayKey("2026-10-12") },
        { id: "b", habitId: reading.id, date: dayKey("2026-10-21") },
      ],
    },
    [dayKey("2026-10-11"), dayKey("2026-10-12"), dayKey("2026-10-13"), ...weekDays],
  );

  const [current, previous] = habitWeeks(byDay, [sunday, lastWeek], thursday);
  const [lane] = current?.lanes ?? [];
  expect(lane?.days.map((day) => day.state)).toEqual([
    "none",
    "none",
    "missed",
    "done",
    "missed",
    "none",
    "none",
  ]);
  expect(laneCount(lane!)).toBe("1/3");

  const [gapLane] = previous?.lanes ?? [];
  expect(gapLane?.days.map((day) => day.state)).not.toContain("missed");
  expect(gapLane).toMatchObject({ active: false, doneCount: 1 });
  expect(laneCount(gapLane!)).toBe("1");
});

test("adding an archived habit's name restores it from today, keeping its days", async () => {
  await habitActions.addHabit({ name: "Exercise", icon: "run" });
  const exercise = await onlyHabit();
  await habitActions.toggleHabit(exercise.id, dayKey("2026-10-01"));
  await habitActions.archiveHabit(exercise.id);

  await habitActions.addHabit({ name: "  exercise ", icon: "workout" });

  expect(await onlyHabit()).toMatchObject({
    id: exercise.id,
    name: "Exercise",
    icon: "workout",
    archived: false,
    createdOn: localDayKey(new Date()),
  });
  expect(await completions()).toHaveLength(1);
});

// Restoring moves createdOn to today, the day builtOn was set: the dates alone can't tell these apart.
test("a habit built, restored the same day and then archived is dropped, not built", async () => {
  await habitActions.addHabit({ name: "Read", icon: "book" });
  const read = await onlyHabit();
  await habitActions.toggleHabit(read.id, dayKey("2026-10-01"));

  await habitActions.markHabitBuilt(read.id);
  expect(isBuilt(await onlyHabit())).toBe(true);

  await habitActions.restoreHabit(read.id);
  expect(isBuilt(await onlyHabit())).toBe(false);

  await habitActions.archiveHabit(read.id);
  expect(await onlyHabit()).toMatchObject({ archived: true });
  expect(isBuilt(await onlyHabit())).toBe(false);
});

test("a name an active habit has is refused, on add and on rename", async () => {
  await habitActions.addHabit({ name: "Read", icon: "book" });
  await habitActions.addHabit({ name: "Run", icon: "run" });
  const run = (await space.query("habits")).find((row) => row.name === "Run")!;

  await expect(habitActions.addHabit({ name: "READ", icon: "book" })).rejects.toThrow();
  await expect(habitActions.updateHabit(run.id, { name: "read", icon: "run" })).rejects.toThrow(
    "Another habit is called read",
  );
  await habitActions.updateHabit(run.id, { name: "Jog", icon: "run" });
  expect((await space.query("habits")).map((row) => row.name).toSorted()).toEqual(["Jog", "Read"]);
});

test("deleting a habit removes its days too", async () => {
  await habitActions.addHabit({ name: "Read", icon: "book" });
  const read = await onlyHabit();
  await habitActions.toggleHabit(read.id, dayKey("2026-10-01"));
  await habitActions.archiveHabit(read.id);

  await habitActions.deleteHabit(read.id);

  expect(await space.query("habits")).toEqual([]);
  expect(await completions()).toEqual([]);
});

test("merging keeps the oldest habit, with every day and the active row's start", async () => {
  const archived = habit("Exercise", dayKey("2026-09-01"), true);
  const active = { ...habit("exercise", dayKey("2026-10-10")), icon: "run" as const };
  await space.transaction((tx) => {
    insert(tx, "habits", archived);
    insert(tx, "habits", active);
    insert(tx, "habitCompletions", {
      id: "a",
      habitId: archived.id,
      date: dayKey("2026-09-02"),
    });
    insert(tx, "habitCompletions", {
      id: "b",
      habitId: active.id,
      date: dayKey("2026-10-11"),
    });
    // Done the same day as "a", so kept once
    insert(tx, "habitCompletions", {
      id: "c",
      habitId: active.id,
      date: dayKey("2026-09-02"),
    });
  });

  await habitActions.mergeDuplicateHabits();
  await habitActions.mergeDuplicateHabits();

  expect(await space.get("habits", archived.id)).toEqual({
    ...archived,
    name: "exercise",
    icon: "run",
    createdOn: dayKey("2026-10-10"),
    archived: false,
  });
  expect(await space.get("habits", active.id)).toMatchObject({
    mergedInto: archived.id,
    archived: true,
  });
  expect(await completions()).toEqual([
    expect.objectContaining({ habitId: archived.id, date: "2026-09-02" }),
    expect.objectContaining({ habitId: archived.id, date: "2026-10-11" }),
  ]);
});

test("a day marked on a merged habit before the merge reached its device joins the habit it became", async () => {
  const kept = habit("Run", dayKey("2026-09-01"));
  const other = habit("run", dayKey("2026-09-05"));
  await space.transaction((tx) => {
    insert(tx, "habits", kept);
    insert(tx, "habits", other);
  });
  await habitActions.mergeDuplicateHabits();
  // As the other device's check-in arrives, made before the merge reached it
  await space.insert("habitCompletions", {
    id: "late",
    habitId: other.id,
    date: dayKey("2026-09-06"),
  });

  const shown = await space.transaction(readAllHabitRows);
  expect(shown.habits.map((row) => row.id)).toEqual([kept.id]);
  expect(shown.completions).toMatchObject([{ habitId: kept.id, date: "2026-09-06" }]);

  await habitActions.mergeDuplicateHabits();
  expect(await completions()).toMatchObject([{ habitId: kept.id, date: "2026-09-06" }]);
});

/** Run and run merged into Run, then a day marked on run that arrives late, as from another device. */
async function mergedWithLateDay(): Promise<{ kept: Habit; other: Habit }> {
  const kept = habit("Run", dayKey("2026-09-01"));
  const other = habit("run", dayKey("2026-09-05"));
  await space.transaction((tx) => {
    insert(tx, "habits", kept);
    insert(tx, "habits", other);
  });
  await habitActions.mergeDuplicateHabits();
  await space.insert("habitCompletions", {
    id: "late",
    habitId: other.id,
    date: dayKey("2026-09-06"),
  });
  return { kept, other };
}

test("unmarking a day that shows done from a merged habit unmarks it", async () => {
  const { kept } = await mergedWithLateDay();

  await habitActions.toggleHabit(kept.id, dayKey("2026-09-06"));

  expect(await completions()).toEqual([]);
});

test("archiving a habit whose only day came from a merged habit keeps it", async () => {
  const { kept } = await mergedWithLateDay();

  await habitActions.archiveHabit(kept.id);

  expect(await space.get("habits", kept.id)).toMatchObject({ archived: true });
  expect(await completions()).toHaveLength(1);
});

test("a habit merged into one deleted elsewhere shows again, with its days", async () => {
  const { kept, other } = await mergedWithLateDay();
  // As a device that hadn't seen the merge deletes Run
  await space.delete("habits", kept.id);

  const shown = await space.transaction(readAllHabitRows);

  expect(shown.habits.map((row) => row.id)).toEqual([other.id]);
  expect(shown.completions).toMatchObject([{ habitId: other.id }]);
});

test("deleting a habit deletes the habits merged into it and their days", async () => {
  const kept = habit("Run", dayKey("2026-09-01"));
  const other = habit("run", dayKey("2026-09-05"));
  await space.transaction((tx) => {
    insert(tx, "habits", kept);
    insert(tx, "habits", other);
  });
  await habitActions.mergeDuplicateHabits();
  await space.insert("habitCompletions", {
    id: "late",
    habitId: other.id,
    date: dayKey("2026-09-06"),
  });

  await habitActions.deleteHabit(kept.id);

  expect(await space.query("habits")).toEqual([]);
  expect(await completions()).toEqual([]);
});

test("merging habits that are all archived keeps the oldest as it was", () => {
  const first = habit("Run", dayKey("2026-09-01"), true);
  const second = habit("run", dayKey("2026-09-05"), true);
  expect(mergeHabits([second, first])).toEqual(first);
});

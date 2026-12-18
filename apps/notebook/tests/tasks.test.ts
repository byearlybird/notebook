import { afterEach, beforeEach, expect, test } from "vite-plus/test";
import type { DayKey } from "@studio/utils";
import type { Entry, EntryID } from "../src/entries/entry-schema";
import { readListedTasks, taskSections } from "../src/tasks/task-queries";
import type { ListedTask, TaskEntry } from "../src/tasks/task-queries";
import {
  currentTask,
  moveTheRest,
  recordOutcome,
  startReview,
  tallyReview,
} from "../src/tasks/task-review";
import { dayKey, entryID, insertAll, nextEntryID, openTestNotebook } from "./testing";
import type { TestNotebook } from "./testing";

let space: TestNotebook;

beforeEach(async () => {
  space = await openTestNotebook();
});

afterEach(() => space.close());

function filed(text: string) {
  return {
    id: nextEntryID(),
    text,
    createdAt: "2026-10-01T10:00:00.000Z",
    date: dayKey("2026-10-22"),
    sortKey: "a0",
    parentId: null,
    pinned: false,
    collapsed: false,
  };
}

function task(text: string, overrides: Partial<TaskEntry> = {}): TaskEntry {
  return { ...filed(text), kind: "task", status: "incomplete", ...overrides };
}

function note(text: string, overrides: Partial<Extract<Entry, { kind: "note" }>> = {}): Entry {
  return { ...filed(text), kind: "note", status: null, ...overrides };
}

function listed(text: string, date: DayKey): ListedTask {
  return { task: task(text, { date }), parentText: null, hasChildren: false };
}

async function listedTexts(keptIds: EntryID[] = []): Promise<string[]> {
  return (await space.transaction((tx) => readListedTasks(tx, keptIds))).map(
    ({ task, parentText }) => (parentText ? `${parentText} > ${task.text}` : task.text),
  );
}

const today = new Date(2026, 9, 22);

test("tasks split into today, past and upcoming by their day", () => {
  const sections = taskSections(
    [
      listed("today", dayKey("2026-10-22")),
      listed("yesterday", dayKey("2026-10-21")),
      listed("last week", dayKey("2026-10-11")),
      listed("earlier this week", dayKey("2026-10-19")),
      listed("tomorrow", dayKey("2026-10-23")),
      listed("next month", dayKey("2026-11-02")),
    ],
    today,
  );

  const texts = (tasks: ListedTask[]) => tasks.map(({ task }) => task.text);
  expect(texts(sections.today)).toEqual(["today"]);
  expect(texts(sections.past)).toEqual(["yesterday", "earlier this week", "last week"]);
  expect(texts(sections.upcoming)).toEqual(["tomorrow", "next month"]);
});

test("tasks filed on the same day keep their order within a section", () => {
  const sections = taskSections(
    [
      listed("first", dayKey("2026-10-20")),
      listed("second", dayKey("2026-10-20")),
      listed("newer", dayKey("2026-10-21")),
    ],
    today,
  );

  expect(sections.past.map(({ task }) => task.text)).toEqual(["newer", "first", "second"]);
});

test("only incomplete tasks are listed, in the order their day shows them", async () => {
  await insertAll(space, [
    task("second", { sortKey: "a1" }),
    task("first", { sortKey: "a0" }),
    task("done", { sortKey: "a2", status: "complete" }),
    note("a note", { sortKey: "a3" }),
  ]);

  expect(await listedTexts()).toEqual(["first", "second"]);
});

test("a nested task is listed under the text of the entry it sits in", async () => {
  const trip = note("Plan trip");
  const flights = task("Book flights", { parentId: trip.id });
  await insertAll(space, [trip, flights]);

  expect(await listedTexts()).toEqual(["Plan trip > Book flights"]);
});

test("a task with entries under it says so, since those keep it from being deleted", async () => {
  const flights = task("Book flights");
  const seat = note("Window seat", { parentId: flights.id });
  await insertAll(space, [flights, seat, task("Pack", { sortKey: "a1" })]);

  const tasks = await space.transaction((tx) => readListedTasks(tx, []));
  expect(tasks.map(({ task, hasChildren }) => [task.text, hasChildren])).toEqual([
    ["Book flights", true],
    ["Pack", false],
  ]);
});

test("a task completed on screen stays listed while it's kept", async () => {
  const done = task("done", { status: "complete" });
  await insertAll(space, [done, task("open", { sortKey: "a1" })]);

  expect(await listedTexts([done.id])).toEqual(["done", "open"]);
});

test("a task whose parent was deleted on another device is still listed", async () => {
  await insertAll(space, [
    task("orphan", { parentId: entryID("00000000-0000-4000-8000-999999999999") }),
  ]);

  expect(await listedTexts()).toEqual(["orphan"]);
});

test("a review steps through Past's open tasks in its order, then ends", () => {
  const kept = { ...listed("done already", dayKey("2026-10-21")) };
  kept.task = { ...kept.task, status: "complete" };
  let review = startReview([
    listed("yesterday", dayKey("2026-10-21")),
    kept,
    listed("last week", dayKey("2026-10-11")),
  ]);

  expect(currentTask(review)?.task.text).toBe("yesterday");
  review = recordOutcome(review, "moved");
  expect(currentTask(review)?.task.text).toBe("last week");
  review = recordOutcome(review, "skipped");
  expect(currentTask(review)).toBeNull();
  expect(recordOutcome(review, "closed")).toBe(review);
  expect(tallyReview(review)).toEqual({ moved: 1, closed: 0, skipped: 1 });
});

test("moving the rest leaves tasks under another entry where they are", () => {
  const under = listed("under a note", dayKey("2026-10-20"));
  under.task = { ...under.task, parentId: nextEntryID() };
  const review = recordOutcome(
    startReview([
      listed("handled", dayKey("2026-10-21")),
      under,
      listed("loose", dayKey("2026-10-19")),
    ]),
    "closed",
  );

  const { review: ended, moving } = moveTheRest(review);

  expect(moving.map((task) => task.text)).toEqual(["loose"]);
  expect(currentTask(ended)).toBeNull();
  expect(tallyReview(ended)).toEqual({ moved: 1, closed: 1, skipped: 1 });
});

import { httpRelay } from "@byearlybird/starling-client";
import { memoryStorage, openSpace } from "@byearlybird/starling-client/testing";
import { afterEach, beforeEach, expect, test } from "vite-plus/test";
import { collections, type NotebookSpace } from "../src/db.ts";
import type { Entry, EntryID } from "../src/entries/entry-schema.ts";
import {
  readListedTasks,
  taskSections,
  type ListedTask,
  type TaskEntry,
} from "../src/tasks/task-queries.ts";
import { entryID } from "./test-utils.ts";

let space: NotebookSpace;

// Each test gets fresh in-memory data that never syncs.
beforeEach(async () => {
  space = await openSpace({
    storage: memoryStorage(),
    relay: httpRelay({ url: "http://localhost/relay/" }),
    collections,
  });
});

afterEach(() => space.close());

let nextId = 0;

function filed(text: string) {
  nextId += 1;
  return {
    id: entryID(`00000000-0000-4000-8000-${String(nextId).padStart(12, "0")}`),
    text,
    createdAt: "2026-10-01T10:00:00.000Z",
    date: "2026-10-22",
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

function listed(text: string, date: string): ListedTask {
  return { task: task(text, { date }), parentText: null, hasChildren: false };
}

async function insertAll(entries: Entry[]): Promise<void> {
  await space.transaction(async (tx) => {
    for (const row of entries) await tx.insert("entries", row);
  });
}

async function listedTexts(keptIds: EntryID[] = []): Promise<string[]> {
  return (await readListedTasks(space, keptIds)).map(({ task, parentText }) =>
    parentText ? `${parentText} > ${task.text}` : task.text,
  );
}

const today = new Date(2026, 9, 22);

test("tasks split into today, past and upcoming by their day", () => {
  const sections = taskSections(
    [
      listed("today", "2026-10-22"),
      listed("yesterday", "2026-10-21"),
      listed("last week", "2026-10-11"),
      listed("earlier this week", "2026-10-19"),
      listed("tomorrow", "2026-10-23"),
      listed("next month", "2026-11-02"),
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
    [listed("first", "2026-10-20"), listed("second", "2026-10-20"), listed("newer", "2026-10-21")],
    today,
  );

  expect(sections.past.map(({ task }) => task.text)).toEqual(["newer", "first", "second"]);
});

test("only incomplete tasks are listed, in the order their day shows them", async () => {
  await insertAll([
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
  await insertAll([trip, flights]);

  expect(await listedTexts()).toEqual(["Plan trip > Book flights"]);
});

test("a task with entries under it says so, since those keep it from being deleted", async () => {
  const flights = task("Book flights");
  const seat = note("Window seat", { parentId: flights.id });
  await insertAll([flights, seat, task("Pack", { sortKey: "a1" })]);

  const tasks = await readListedTasks(space, []);
  expect(tasks.map(({ task, hasChildren }) => [task.text, hasChildren])).toEqual([
    ["Book flights", true],
    ["Pack", false],
  ]);
});

test("a task completed on screen stays listed while it's kept", async () => {
  const done = task("done", { status: "complete" });
  await insertAll([done, task("open", { sortKey: "a1" })]);

  expect(await listedTexts([done.id])).toEqual(["done", "open"]);
});

test("a task whose parent was deleted on another device is still listed", async () => {
  await insertAll([task("orphan", { parentId: entryID("00000000-0000-4000-8000-999999999999") })]);

  expect(await listedTexts()).toEqual(["orphan"]);
});

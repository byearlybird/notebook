import { httpRelay } from "@byearlybird/starling-client";
import { memoryStorage, openSpace } from "@byearlybird/starling-client/testing";
import { orThrow } from "@studio/utils";
import { afterEach, beforeEach, expect, test } from "vite-plus/test";
import { exportNotebook, importNotebook } from "../src/backup/backup-actions.ts";
import { parseNotebookBackup, type NotebookBackup } from "../src/backup/backup-schema.ts";
import { collections, wholeEntries, type NotebookSpace } from "../src/db.ts";
import { createEntryActions } from "../src/entries/entry-actions.ts";
import { createHabitActions } from "../src/habits/habit-actions.ts";

let space: NotebookSpace;

// Fresh in-memory data that never syncs.
function openNotebook(): Promise<NotebookSpace> {
  return openSpace({
    storage: memoryStorage(),
    relay: httpRelay({ url: "http://localhost/relay/" }),
    collections,
  });
}

beforeEach(async () => {
  space = await openNotebook();
});

afterEach(() => space.close());

/** A notebook's export as a file would carry it: written as JSON, read back and parsed. */
async function exportThroughFile(from: NotebookSpace): Promise<NotebookBackup> {
  const json: unknown = JSON.parse(JSON.stringify(await exportNotebook(from)));
  return orThrow(parseNotebookBackup(json), "Exported notebook");
}

/** A milk note with a task under it, and a reading habit done on 2026-09-01. */
async function writeSample(): Promise<void> {
  const entries = createEntryActions(space);
  await entries.createEntry({
    date: new Date(2026, 8, 1),
    content: { kind: "note", text: "groceries", status: null },
    parentId: null,
  });
  const [parent] = wholeEntries(await space.query("entries"));
  await entries.appendChildren(parent.id, [{ kind: "task", text: "milk", status: "incomplete" }]);

  const habits = createHabitActions(space);
  await habits.addHabit({ name: "read", icon: "book" });
  const [habit] = (await space.query("habits")).data;
  await habits.toggleHabit(habit.id, "2026-09-01");
}

/** What a notebook says, without the IDs an import replaces. */
async function contents(of: NotebookSpace) {
  const entries = wholeEntries(await of.query("entries"));
  const habits = (await of.query("habits")).data;
  const completions = (await of.query("habitCompletions")).data;
  return {
    entries: entries
      .map((entry) => ({
        kind: entry.kind,
        text: entry.text,
        status: entry.status,
        date: entry.date,
        parent: entries.find((parent) => parent.id === entry.parentId)?.text ?? null,
      }))
      .sort((a, b) => a.text.localeCompare(b.text)),
    habits: habits.map((habit) => ({
      name: habit.name,
      doneOn: completions.filter((c) => c.habitId === habit.id).map((c) => c.date),
    })),
  };
}

test("an export imported into another notebook brings over its entries, nesting and habits", async () => {
  await writeSample();
  const backup = await exportThroughFile(space);

  const other = await openNotebook();
  try {
    const counts = await importNotebook(other, backup);

    expect(counts).toEqual({ entries: 2, habits: 1, habitCompletions: 1 });
    expect(await contents(other)).toEqual(await contents(space));
    expect((await contents(other)).entries).toContainEqual(
      expect.objectContaining({ text: "milk", parent: "groceries" }),
    );
  } finally {
    await other.close();
  }
});

test("importing a notebook's own export adds nothing", async () => {
  await writeSample();
  const before = await contents(space);

  const counts = await importNotebook(space, await exportThroughFile(space));

  expect(counts).toEqual({ entries: 0, habits: 0, habitCompletions: 0 });
  expect(await contents(space)).toEqual(before);
});

test("importing the same file into another notebook twice adds it once", async () => {
  await writeSample();
  const backup = await exportThroughFile(space);

  const other = await openNotebook();
  try {
    await importNotebook(other, backup);
    const counts = await importNotebook(other, backup);

    expect(counts).toEqual({ entries: 0, habits: 0, habitCompletions: 0 });
    expect(await contents(other)).toEqual(await contents(space));
  } finally {
    await other.close();
  }
});

test("an entry deleted since the export comes back, under its parent", async () => {
  await writeSample();
  const backup = await exportThroughFile(space);
  const before = await contents(space);
  const milk = wholeEntries(await space.query("entries")).find((entry) => entry.text === "milk");
  if (!milk) throw new Error("Sample has no milk task");
  await space.delete("entries", milk.id);

  const counts = await importNotebook(space, backup);

  expect(counts.entries).toBe(1);
  expect(await contents(space)).toEqual(before);
});

test("a file that isn't a notebook export, or has a malformed record, is refused", async () => {
  await writeSample();
  const backup = await exportNotebook(space);
  const [first, ...rest] = backup.entries;

  expect(parseNotebookBackup({ entries: [] }).ok).toBe(false);
  expect(parseNotebookBackup({ ...backup, version: 2 }).ok).toBe(false);
  expect(
    parseNotebookBackup({
      ...backup,
      entries: [{ ...first, kind: "task", status: null }, ...rest],
    }),
  ).toEqual({ ok: false, error: { kind: "invalid", label: "task status" } });
  expect(
    parseNotebookBackup({ ...backup, entries: [{ ...first, date: "Sep 1" }, ...rest] }),
  ).toEqual({ ok: false, error: { kind: "invalid", label: "entry date" } });
});

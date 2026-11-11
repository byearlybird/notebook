import { orThrow } from "@studio/utils";
import { afterEach, beforeEach, expect, test } from "vite-plus/test";
import { deleteAllData, exportNotebook, importNotebook } from "../src/backup/backup-actions";
import { parseNotebookBackup } from "../src/backup/backup-schema";
import { parseCalendarLink } from "../src/calendars/calendar-schema";
import { newEntryID, parseEntryID } from "../src/entries/entry-schema";
import type { NotebookBackup } from "../src/backup/backup-schema";
import type { NotebookSpace } from "../src/db";
import { createEntryActions } from "../src/entries/entry-actions";
import { toggleTaskStatus } from "../src/entries/entry-model";
import { createHabitActions } from "../src/habits/habit-actions";
import { dayKey, entryID, openTestNotebook } from "../src/testing";
import type { TestNotebook } from "../src/testing";

let space: TestNotebook;

beforeEach(async () => {
  space = await openTestNotebook();
});

afterEach(() => space.close());

/** A notebook's export as a file would carry it: written as JSON, read back and parsed. */
async function exportThroughFile(from: NotebookSpace): Promise<NotebookBackup> {
  const { backup } = await exportNotebook(from);
  const json: unknown = JSON.parse(JSON.stringify(backup));
  return orThrow(parseNotebookBackup(json), "Exported notebook");
}

/**
 * A pinned groceries note with a milk task under it, a reading habit done on
 * 2026-09-01, and a recap of that week.
 */
async function writeSample(): Promise<void> {
  const entries = createEntryActions(space);
  await space.insert("entries", {
    id: newEntryID(),
    createdAt: "2026-09-01T10:00:00.000Z",
    date: dayKey("2026-09-01"),
    sortKey: "a0",
    parentId: null,
    pinned: true,
    collapsed: false,
    kind: "note",
    text: "groceries",
    status: null,
  });
  const [parent] = await space.query("entries");
  await entries.appendChildren(parent!.id, [{ kind: "task", text: "milk", status: "incomplete" }]);

  const habits = createHabitActions(space);
  await habits.addHabit({ name: "read", icon: "book" });
  const [habit] = await space.query("habits");
  await habits.toggleHabit(habit!.id, dayKey("2026-09-01"));

  await space.insert("recaps", {
    weekStart: dayKey("2026-08-31"),
    summary: "You shopped.",
    generatedAt: new Date(2026, 8, 6).toISOString(),
  });
}

/** What a notebook says, without the IDs an import replaces. */
async function contents(of: NotebookSpace) {
  const entries = await of.query("entries");
  const habits = await of.query("habits");
  const completions = await of.query("habitCompletions");
  const recaps = await of.query("recaps");
  return {
    entries: entries
      .map((entry) => ({
        kind: entry.kind,
        text: entry.text,
        status: entry.status,
        date: entry.date,
        pinned: entry.pinned,
        parent: entries.find((parent) => parent.id === entry.parentId)?.text ?? null,
      }))
      .sort((a, b) => a.text.localeCompare(b.text)),
    habits: habits.map((habit) => ({
      name: habit.name,
      doneOn: completions.filter((c) => c.habitId === habit.id).map((c) => c.date),
    })),
    recaps: recaps.map(({ weekStart, summary, generatedAt }) => ({
      weekStart,
      summary,
      generatedAt,
    })),
  };
}

test("an export imported into another notebook brings over its entries, nesting, habits and recaps", async () => {
  await writeSample();
  const backup = await exportThroughFile(space);

  const other = await openTestNotebook();
  try {
    const counts = await importNotebook(other, backup);

    expect(counts).toEqual({ entries: 2, habits: 1, habitCompletions: 1, recaps: 1 });
    expect(await contents(other)).toEqual(await contents(space));
    expect((await contents(other)).entries).toContainEqual(
      expect.objectContaining({ text: "milk", parent: "groceries" }),
    );
  } finally {
    await other.close();
  }
});

test("importing a file again, or a notebook's own export, adds nothing", async () => {
  await writeSample();
  const backup = await exportThroughFile(space);
  const before = await contents(space);
  const nothing = { entries: 0, habits: 0, habitCompletions: 0, recaps: 0 };

  // Records found under their own IDs.
  expect(await importNotebook(space, backup)).toEqual(nothing);
  expect(await contents(space)).toEqual(before);

  // Records found under the IDs an earlier import gave them.
  const other = await openTestNotebook();
  try {
    await importNotebook(other, backup);
    expect(await importNotebook(other, backup)).toEqual(nothing);
    expect(await contents(other)).toEqual(await contents(space));
  } finally {
    await other.close();
  }
});

test("an entry deleted since the export comes back, under its parent", async () => {
  await writeSample();
  const backup = await exportThroughFile(space);
  const before = await contents(space);
  const milk = (await space.query("entries")).find((entry) => entry.text === "milk");
  if (!milk) throw new Error("Sample has no milk task");
  await space.delete("entries", milk.id);

  const counts = await importNotebook(space, backup);

  expect(counts.entries).toBe(1);
  expect(await contents(space)).toEqual(before);
});

test("importing a file again leaves what was deleted since the last import deleted", async () => {
  await writeSample();
  const backup = await exportThroughFile(space);

  const other = await openTestNotebook();
  try {
    await importNotebook(other, backup);
    const milk = (await other.query("entries")).find((entry) => entry.text === "milk");
    if (!milk) throw new Error("Import has no milk task");
    await other.delete("entries", milk.id);
    const [habit] = await other.query("habits");
    await createHabitActions(other).toggleHabit(habit!.id, dayKey("2026-09-01"));
    const after = await contents(other);

    expect(await importNotebook(other, backup)).toEqual({
      entries: 0,
      habits: 0,
      habitCompletions: 0,
      recaps: 0,
    });
    expect(await contents(other)).toEqual(after);
  } finally {
    await other.close();
  }
});

test("a cancelled task survives export and import", async () => {
  await writeSample();
  const milk = (await space.query("entries")).find((entry) => entry.text === "milk");
  if (!milk) throw new Error("Sample has no milk task");
  await createEntryActions(space).updateEntry(milk.id, (content) =>
    toggleTaskStatus(content, "cancelled"),
  );

  const backup = await exportThroughFile(space);

  expect(backup.entries.find((entry) => entry.id === milk.id)).toMatchObject({
    status: "cancelled",
  });
});

test("a file that isn't a notebook export, or has a malformed record, is refused", async () => {
  await writeSample();
  const { backup } = await exportNotebook(space);
  const [first, ...rest] = backup.entries;

  expect(parseNotebookBackup({ entries: [] }).ok).toBe(false);
  expect(parseNotebookBackup({ ...backup, version: 4 }).ok).toBe(false);
  expect(
    parseNotebookBackup({
      ...backup,
      entries: [{ ...first, kind: "task", status: null }, ...rest],
    }),
  ).toEqual({ ok: false, error: { kind: "invalid", label: "task status" } });
  expect(
    parseNotebookBackup({ ...backup, entries: [{ ...first, date: "Sep 1" }, ...rest] }),
  ).toEqual({ ok: false, error: { kind: "invalid", label: "entry date" } });
  expect(
    parseNotebookBackup({ ...backup, recaps: [{ ...backup.recaps[0], weekStart: null }] }),
  ).toEqual({ ok: false, error: { kind: "invalid", label: "recap week" } });
});

test("a version 2 file, from before recaps, imports with none", async () => {
  await writeSample();
  const {
    backup: { recaps: _, ...exported },
  } = await exportNotebook(space);

  const backup = orThrow(parseNotebookBackup({ ...exported, version: 2 }), "Version 2 file");

  expect(backup.recaps).toEqual([]);
  expect(backup.entries).toHaveLength(2);
});

test("an older file's moods import as notes", async () => {
  await writeSample();
  const { backup } = await exportNotebook(space);
  const json = JSON.parse(JSON.stringify(backup)) as { entries: Record<string, unknown>[] };
  // As versions with moods wrote one.
  const groceries = json.entries.find((entry) => entry.text === "groceries")!;
  groceries.kind = "mood";

  const imported = orThrow(parseNotebookBackup(json), "File with a mood");

  expect(imported.entries.find((entry) => entry.text === "groceries")).toMatchObject({
    kind: "note",
    status: null,
  });
});

test("an entry stored without a valid kind is left out of the export, which still imports", async () => {
  await writeSample();
  // Pulled changes aren't checked, so this stores what a damaged row looks like.
  const damaged = entryID("damaged");
  await space.receive({
    kind: "create",
    collection: "entries",
    entityID: damaged,
    value: {
      id: damaged,
      createdAt: new Date(2026, 8, 1, 10).toISOString(),
      date: dayKey("2026-09-01"),
      sortKey: "a1",
      parentId: null,
      pinned: false,
      collapsed: false,
      kind: "idea",
      text: "an idea",
      status: null,
    },
  });

  const { backup, skipped } = await exportNotebook(space);
  const json: unknown = JSON.parse(JSON.stringify(backup));

  expect(skipped).toEqual([
    { collection: "entries", id: damaged, error: { kind: "invalid", label: "entry kind" } },
  ]);
  expect(backup.entries.map((entry) => entry.text).sort()).toEqual(["groceries", "milk"]);
  expect(parseNotebookBackup(json).ok).toBe(true);
});

test("a version 1 file's week entries import pinned, on the day they were created", async () => {
  const filed = {
    createdAt: new Date(2026, 8, 2, 9).toISOString(),
    sortKey: "a0",
    collapsed: false,
    kind: "note",
    status: null,
  };
  const file = {
    format: "notebook",
    version: 1,
    entries: [
      {
        ...filed,
        id: "plan",
        text: "plan",
        date: dayKey("2026-08-30"),
        period: "week",
        parentId: null,
      },
      {
        ...filed,
        id: "step",
        text: "step",
        // Written later in the week, but filed with its root.
        createdAt: new Date(2026, 8, 4, 9).toISOString(),
        date: dayKey("2026-08-30"),
        period: "week",
        parentId: "plan",
      },
      {
        ...filed,
        id: "today",
        text: "today",
        date: dayKey("2026-09-03"),
        period: "day",
        parentId: null,
      },
    ],
    habits: [],
    habitCompletions: [],
  };

  const backup = orThrow(parseNotebookBackup(file), "Version 1 file");

  expect(backup.version).toBe(3);
  expect(backup.entries.map(({ text, date, pinned }) => ({ text, date, pinned }))).toEqual([
    { text: "plan", date: dayKey("2026-09-02"), pinned: true },
    { text: "step", date: dayKey("2026-09-02"), pinned: false },
    { text: "today", date: dayKey("2026-09-03"), pinned: false },
  ]);
});

test("a file too large for one transaction imports whole", async () => {
  await writeSample();
  const backup = await exportThroughFile(space);
  const [note] = backup.entries.filter((entry) => entry.parentId === null);
  if (!note) throw new Error("Sample has no root entry");
  // About 2 MB of entries, more than twice what one Starling transaction can sync.
  const entries = Array.from({ length: 3000 }, (_, i) => ({
    ...note,
    id: orThrow(parseEntryID(`bulk-${i}`), "Bulk entry ID"),
    text: `note ${i} `.padEnd(400, "."),
  }));

  const other = await openTestNotebook();
  try {
    const counts = await importNotebook(other, { ...backup, entries });

    expect(counts.entries).toBe(3000);
    expect(await other.query("entries")).toHaveLength(3000);
  } finally {
    await other.close();
  }
});

test("deleting all data empties every collection", async () => {
  await writeSample();
  await space.insert("calendars", {
    name: "Personal",
    link: orThrow(parseCalendarLink("https://example.com/basic.ics"), "Test calendar link"),
  });

  await deleteAllData(space);

  expect(await space.query("entries")).toEqual([]);
  expect(await space.query("habits")).toEqual([]);
  expect(await space.query("habitCompletions")).toEqual([]);
  expect(await space.query("recaps")).toEqual([]);
  expect(await space.query("calendars")).toEqual([]);
});

test("a backup restores what deleting all data removed", async () => {
  await writeSample();
  const before = await contents(space);
  const backup = await exportThroughFile(space);

  await deleteAllData(space);
  await importNotebook(space, backup);

  expect(await contents(space)).toEqual(before);
});

import { orThrow } from "@studio/utils";
import { afterEach, beforeEach, expect, test } from "vite-plus/test";
import { backUpNotebook } from "../src/backup/backup-actions";
import { newCalendarAccountID } from "../src/calendar/calendar-account";
import { parseNotebookBackup } from "../src/backup/backup-schema";
import type { NotebookBackup } from "../src/backup/backup-schema";
import { dayKey, entryID, notebookActions, openTestNotebook } from "./testing";
import type { TestNotebook } from "./testing";

let space: TestNotebook;

beforeEach(async () => {
  space = await openTestNotebook();
});

afterEach(() => space.close());

async function backupThroughFile(from: TestNotebook): Promise<NotebookBackup> {
  const { backup } = await from.transaction(backUpNotebook);
  const json: unknown = JSON.parse(JSON.stringify(backup));
  return orThrow(parseNotebookBackup(json), "Notebook backup");
}

async function writeSample(): Promise<void> {
  const entries = notebookActions(space);
  await entries.createEntry({
    date: new Date(2026, 8, 1),
    content: { kind: "note", text: "groceries", status: null },
    parentId: null,
  });
  const [parent] = await space.query("entries");
  await entries.setPinned(parent!.id, true);
  await entries.createEntry({
    date: new Date(2026, 8, 1),
    content: { kind: "task", text: "milk", status: "incomplete" },
    parentId: parent!.id,
  });

  const habits = notebookActions(space);
  await habits.addHabit({ name: "read", icon: "book" });
  const [habit] = await space.query("habits");
  await habits.toggleHabit(habit!.id, dayKey("2026-09-01"));

  await notebookActions(space).saveRecap(
    dayKey("2026-08-31"),
    "You shopped.",
    new Date(2026, 8, 6).toISOString(),
  );
}

async function contents(of: TestNotebook) {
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

test("a backup restored into another notebook brings over its entries, nesting, habits and recaps", async () => {
  await writeSample();
  const backup = await backupThroughFile(space);

  const other = await openTestNotebook();
  try {
    await notebookActions(other).restoreNotebook(backup);

    expect(await contents(other)).toEqual(await contents(space));
    expect((await contents(other)).entries).toContainEqual(
      expect.objectContaining({ text: "milk", parent: "groceries" }),
    );
  } finally {
    await other.close();
  }
});

test("a restore leaves the notebook as the backup was, whatever changed since", async () => {
  await writeSample();
  const backup = await backupThroughFile(space);
  const before = await contents(space);
  const actions = notebookActions(space);
  const milk = (await space.query("entries")).find((entry) => entry.text === "milk");
  if (!milk) throw new Error("Sample has no milk task");
  await space.delete("entries", milk.id);
  await actions.createEntry({
    date: new Date(2026, 8, 2),
    content: { kind: "note", text: "added later", status: null },
    parentId: null,
  });
  await actions.addHabit({ name: "stretch", icon: "workout" });

  await actions.restoreNotebook(backup);
  expect(await contents(space)).toEqual(before);

  await actions.restoreNotebook(backup);
  expect(await contents(space)).toEqual(before);
});

test("a restore leaves the calendar account alone", async () => {
  await writeSample();
  const backup = await backupThroughFile(space);
  await space.insert("calendarAccounts", {
    id: newCalendarAccountID(),
    provider: "fastmail",
    username: "me@example.com",
    appPassword: "secret",
    addresses: [],
    calendars: [],
  });

  await notebookActions(space).restoreNotebook(backup);

  expect(await space.query("calendarAccounts")).toHaveLength(1);
});

test("a file that isn't a notebook backup, or has a malformed record, is refused", async () => {
  await writeSample();
  const { backup } = await space.transaction(backUpNotebook);
  const [first, ...rest] = backup.entries;

  expect(parseNotebookBackup({ entries: [] }).ok).toBe(false);
  expect(parseNotebookBackup({ ...backup, version: 5 }).ok).toBe(false);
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

test("an entry stored without a valid kind is left out of the backup, which still restores", async () => {
  await writeSample();
  const damaged = entryID("damaged");
  const values = {
    createdAt: new Date(2026, 8, 1, 10).toISOString(),
    date: dayKey("2026-09-01"),
    sortKey: "a1",
    parentId: null,
    pinned: false,
    collapsed: false,
    kind: "idea",
    text: "an idea",
    status: null,
  };
  await space.transaction((tx) => tx.insert("entries", damaged, values as never));

  const { backup, skipped } = await space.transaction(backUpNotebook);
  const json: unknown = JSON.parse(JSON.stringify(backup));

  expect(skipped).toEqual([
    { collection: "entries", id: damaged, error: { kind: "invalid", label: "entry kind" } },
  ]);
  expect(backup.entries.map((entry) => entry.text).sort()).toEqual(["groceries", "milk"]);
  expect(parseNotebookBackup(json).ok).toBe(true);
});

test("deleting all data empties every collection", async () => {
  await writeSample();

  await notebookActions(space).deleteAllData();

  expect(await space.query("entries")).toEqual([]);
  expect(await space.query("habits")).toEqual([]);
  expect(await space.query("habitCompletions")).toEqual([]);
  expect(await space.query("recaps")).toEqual([]);
});

test("a backup restores what deleting all data removed", async () => {
  await writeSample();
  const before = await contents(space);
  const backup = await backupThroughFile(space);

  await notebookActions(space).deleteAllData();
  await notebookActions(space).restoreNotebook(backup);

  expect(await contents(space)).toEqual(before);
});

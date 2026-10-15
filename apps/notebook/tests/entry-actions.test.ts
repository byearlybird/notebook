import { httpRelay } from "@byearlybird/starling-client";
import { memoryStorage, openSpace } from "@byearlybird/starling-client/testing";
import { afterEach, beforeEach, expect, test } from "vite-plus/test";
import { collections, wholeEntries, type NotebookSpace } from "../src/db.ts";
import { createEntryActions, type EntryActions } from "../src/entries/entry-actions.ts";
import { newEntryID, type Entry } from "../src/entries/entry-schema.ts";
import { entryID } from "./test-utils.ts";

let space: NotebookSpace;
let entryActions: EntryActions;

// Each test gets fresh in-memory data that never syncs.
beforeEach(async () => {
  space = await openSpace({
    storage: memoryStorage(),
    relay: httpRelay({ url: "http://localhost/relay/" }),
    collections,
  });
  entryActions = createEntryActions(space);
});

afterEach(() => space.close());

async function allEntries(): Promise<Entry[]> {
  return wholeEntries(await space.query("entries"));
}

async function insertAll(entries: Entry[]): Promise<void> {
  await space.transaction(async (tx) => {
    for (const row of entries) await tx.insert("entries", row);
  });
}

let nextId = 0;

function entry(overrides: Partial<Entry> = {}): Entry {
  nextId += 1;
  return {
    id: entryID(`00000000-0000-4000-8000-${String(nextId).padStart(12, "0")}`),
    text: "buy milk",
    createdAt: "2026-09-01T10:00:00.000Z",
    date: "2026-09-01",
    period: "day",
    sortKey: "a0",
    parentId: null,
    kind: "note",
    status: null,
    ...overrides,
  } as Entry;
}

const day = new Date(2026, 8, 1);

test("createEntry appends after its siblings", async () => {
  const first = entry({ sortKey: "a0" });
  await space.insert("entries", first);

  await entryActions.createEntry({
    date: day,
    content: { kind: "note", text: "second", status: null },
    parentId: null,
  });

  const created = (await allEntries()).find((row) => row.text === "second");
  expect(created).toMatchObject({ date: "2026-09-01", period: "day", parentId: null });
  expect(created && created.sortKey > first.sortKey).toBe(true);
});

test("createEntry stores the entry under a caller-chosen id", async () => {
  const id = newEntryID();

  await entryActions.createEntry({
    date: day,
    content: { kind: "note", text: "shown early", status: null },
    parentId: null,
    id,
  });

  expect(await space.get("entries", id)).toMatchObject({ text: "shown early" });
});

test("createEntry files a week entry under the day the week starts", async () => {
  await entryActions.createEntry({
    date: new Date(2026, 8, 3),
    content: { kind: "task", text: "plan", status: "incomplete" },
    parentId: null,
    period: "week",
  });

  const [created] = await allEntries();
  expect(created).toMatchObject({ period: "week", kind: "task", status: "incomplete" });
  expect(created?.date).not.toBe("2026-09-03");
});

test("deleteEntry removes every descendant", async () => {
  const parent = entry();
  const child = entry({ parentId: parent.id });
  const grandchild = entry({ parentId: child.id });
  const other = entry({ sortKey: "a1" });
  await insertAll([parent, child, grandchild, other]);

  await entryActions.deleteEntry(parent.id);

  expect((await allEntries()).map((row) => row.id)).toEqual([other.id]);
});

test("indentEntry nests under the previous sibling and outdentEntry restores filing", async () => {
  const first = entry({ sortKey: "a0" });
  const second = entry({ sortKey: "a1" });
  await insertAll([first, second]);

  await entryActions.indentEntry(second.id);
  expect(await space.get("entries", second.id)).toMatchObject({ parentId: first.id });

  await entryActions.outdentEntry(second.id);
  const outdented = await space.get("entries", second.id);
  expect(outdented).toMatchObject({ parentId: null, date: first.date, period: "day" });
  expect(outdented && outdented.sortKey > first.sortKey).toBe(true);
});

test("indenting twice in a row nests under the latest placement", async () => {
  const first = entry({ sortKey: "a0" });
  const second = entry({ sortKey: "a1" });
  const third = entry({ sortKey: "a2" });
  await insertAll([first, second, third]);

  // Fired without awaiting, as keyboard handlers do.
  const pending = [entryActions.indentEntry(second.id), entryActions.indentEntry(third.id)];
  await Promise.all(pending);

  expect(await space.get("entries", third.id)).toMatchObject({ parentId: first.id });
});

test("moveEntry files an entry under another day and period", async () => {
  const moving = entry({ sortKey: "a0" });
  const target = entry({ date: "2026-08-31", period: "week", sortKey: "a0" });
  await insertAll([moving, target]);

  await entryActions.moveEntry(moving.id, new Date(2026, 7, 31), [target.id, moving.id], "week");

  const moved = await space.get("entries", moving.id);
  expect(moved).toMatchObject({ date: "2026-08-31", period: "week" });
  expect(moved && moved.sortKey > target.sortKey).toBe(true);
});

test("moveEntry refiles the whole tree with its root", async () => {
  const root = entry();
  const child = entry({ parentId: root.id });
  const grandchild = entry({ parentId: child.id });
  await insertAll([root, child, grandchild]);

  await entryActions.moveEntry(root.id, new Date(2026, 8, 2), [root.id], "day");

  const filed = [await space.get("entries", child.id), await space.get("entries", grandchild.id)];
  expect(filed.map((row) => row?.date)).toEqual(["2026-09-02", "2026-09-02"]);
});

test("createEntry files a child with its parent, not the date it was written on", async () => {
  const parent = entry({ date: "2026-08-23", period: "week", kind: "task", status: "incomplete" });
  await space.insert("entries", parent);

  await entryActions.createEntry({
    date: new Date(2026, 8, 1),
    content: { kind: "note", text: "child", status: null },
    parentId: parent.id,
    period: "week",
  });

  const child = (await allEntries()).find((row) => row.text === "child");
  expect(child).toMatchObject({ date: "2026-08-23", period: "week", parentId: parent.id });
});

test("updateEntry writes only content, leaving placement changed elsewhere intact", async () => {
  const row = entry({ kind: "task", status: "incomplete" });
  await space.insert("entries", row);

  // Another device moves the row while this one still holds the old copy.
  await space.update("entries", row.id, { sortKey: "b0" });
  await entryActions.saveEntry({ ...row, text: "buy oat milk" });

  expect(await space.get("entries", row.id)).toMatchObject({ text: "buy oat milk", sortKey: "b0" });
});

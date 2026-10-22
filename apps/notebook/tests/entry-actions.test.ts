import { httpRelay } from "@byearlybird/starling-client";
import { memoryStorage, openSpace } from "@byearlybird/starling-client/testing";
import { afterEach, beforeEach, expect, test } from "vite-plus/test";
import { collections, wholeEntries, type NotebookSpace } from "../src/db.ts";
import { createEntryActions, type EntryActions } from "../src/entries/entry-actions.ts";
import { compareEntries } from "../src/entries/entry-model.ts";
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

/** Every entry's text, in sibling order; for tests whose entries share one list. */
async function textsInOrder(): Promise<string[]> {
  return (await allEntries()).toSorted(compareEntries).map((row) => row.text);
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
    collapsed: false,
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

test("appendChildren adds entries after the parent's children, in order, filed with it", async () => {
  const parent = entry({ sortKey: "a0", date: "2026-09-01", period: "week" });
  const existing = entry({ sortKey: "a0", parentId: parent.id, date: parent.date, period: "week" });
  await insertAll([parent, existing]);

  await entryActions.appendChildren(parent.id, [
    { kind: "task", text: "Walk the dog", status: "incomplete" },
    { kind: "mood", text: "Frustrated", status: null },
  ]);

  const children = (await allEntries())
    .filter((row) => row.parentId === parent.id)
    .toSorted((left, right) => (left.sortKey < right.sortKey ? -1 : 1));
  expect(children.map((row) => row.text)).toEqual(["buy milk", "Walk the dog", "Frustrated"]);
  expect(children[1]).toMatchObject({ kind: "task", date: "2026-09-01", period: "week" });
});

test("appendChildren does nothing once the parent is gone", async () => {
  await entryActions.appendChildren(newEntryID(), [{ kind: "mood", text: "Fine", status: null }]);
  expect(await allEntries()).toEqual([]);
});

test("createEntry places an entry right after a chosen sibling", async () => {
  const one = entry({ sortKey: "a0" });
  const two = entry({ sortKey: "a1" });
  const three = entry({ sortKey: "a2" });
  await insertAll([one, two, three]);

  await entryActions.createEntry({
    date: day,
    content: { kind: "note", text: "after one", status: null },
    parentId: null,
    position: { kind: "after", entryId: one.id },
  });

  const created = (await allEntries()).find((row) => row.text === "after one");
  expect(created && created.sortKey > one.sortKey && created.sortKey < two.sortKey).toBe(true);
});

test("createEntry places an entry before all its siblings", async () => {
  await insertAll([entry({ text: "one", sortKey: "a0" }), entry({ text: "two", sortKey: "a1" })]);

  await entryActions.createEntry({
    date: day,
    content: { kind: "note", text: "first", status: null },
    parentId: null,
    position: { kind: "start" },
  });

  expect(await textsInOrder()).toEqual(["first", "one", "two"]);
});

test("splitEntry keeps the head of the text and files the parts right after it, in order", async () => {
  const task = entry({ kind: "task", status: "complete", text: "call mom and dad", sortKey: "a0" });
  await insertAll([task, entry({ text: "next", sortKey: "a1" })]);

  await entryActions.splitEntry(task.id, "call mom", [
    { id: newEntryID(), content: { kind: "task", text: "and dad", status: "incomplete" } },
    { id: newEntryID(), content: { kind: "note", text: "pasted", status: null } },
  ]);

  expect(await textsInOrder()).toEqual(["call mom", "and dad", "pasted", "next"]);
  // The cut keeps the entry's own status; only its text changes.
  expect(await space.get("entries", task.id)).toMatchObject({ status: "complete" });
});

test("splitEntry files the parts beside a child, under the same parent", async () => {
  const parent = entry({ text: "parent", sortKey: "a0" });
  const child = entry({ text: "left right", sortKey: "a0", parentId: parent.id });
  await insertAll([parent, child]);
  const partId = newEntryID();

  await entryActions.splitEntry(child.id, "left", [
    { id: partId, content: { kind: "note", text: "right", status: null } },
  ]);

  expect(await space.get("entries", partId)).toMatchObject({
    parentId: parent.id,
    date: child.date,
    period: child.period,
  });
});

test("splitEntry does nothing when the entry is gone", async () => {
  await entryActions.splitEntry(newEntryID(), "kept", [
    { id: newEntryID(), content: { kind: "note", text: "part", status: null } },
  ]);

  expect(await allEntries()).toEqual([]);
});

test("mergeEntry appends the text as last typed to another entry and removes it", async () => {
  const into = entry({ kind: "task", status: "incomplete", text: "buy milk", sortKey: "a0" });
  // The stored text lags what was typed, which a pending save had yet to write.
  const merged = entry({ text: " and", sortKey: "a1" });
  await insertAll([into, merged]);

  await entryActions.mergeEntry(merged.id, into.id, " and eggs");

  expect(await allEntries()).toEqual([{ ...into, text: "buy milk and eggs" }]);
});

test("mergeEntry leaves the entry alone when the one it would join is gone", async () => {
  const kept = entry({ text: "kept" });
  await space.insert("entries", kept);

  await entryActions.mergeEntry(kept.id, newEntryID(), kept.text);

  expect(await allEntries()).toEqual([kept]);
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

test("deleteEmptyEntry deletes an entry without children", async () => {
  const cleared = entry({ text: "" });
  const other = entry({ sortKey: "a1" });
  await insertAll([cleared, other]);

  await entryActions.deleteEmptyEntry(cleared.id);

  expect((await allEntries()).map((row) => row.id)).toEqual([other.id]);
});

test("deleteEmptyEntry keeps an entry with children, emptied", async () => {
  const parent = entry({ text: "Project" });
  const child = entry({ parentId: parent.id });
  await insertAll([parent, child]);

  await entryActions.deleteEmptyEntry(parent.id);

  expect(await space.get("entries", parent.id)).toMatchObject({ text: "" });
  expect(await space.get("entries", child.id)).toMatchObject({ parentId: parent.id });
});

test("deleteEntry deletes an entry without children, text and all", async () => {
  const doomed = entry({ text: "Typo" });
  const other = entry({ sortKey: "a1" });
  await insertAll([doomed, other]);

  await entryActions.deleteEntry(doomed.id);

  expect((await allEntries()).map((row) => row.id)).toEqual([other.id]);
});

test("deleteEntry leaves an entry with children untouched", async () => {
  const parent = entry({ text: "Project" });
  const child = entry({ parentId: parent.id });
  await insertAll([parent, child]);

  await entryActions.deleteEntry(parent.id);

  expect(await space.get("entries", parent.id)).toMatchObject({ text: "Project" });
  expect(await space.get("entries", child.id)).toMatchObject({ parentId: parent.id });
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

test("an entry stored before folding existed reads as unfolded and can be folded", async () => {
  const { collapsed: _, ...legacy } = entry();
  // Written as an older version of the app would have, with no flag at all.
  await space.insert("entries", legacy as Entry);

  expect(await space.get("entries", legacy.id)).toMatchObject({ collapsed: false });
  await entryActions.setCollapsed(legacy.id, true);
  expect(await space.get("entries", legacy.id)).toMatchObject({ collapsed: true });
});

test("setCollapsed stores the fold on the entry, leaving its content intact", async () => {
  const note = entry();
  await space.insert("entries", note);

  await entryActions.setCollapsed(note.id, true);
  await entryActions.updateEntry(note.id, (content) => ({ ...content, text: "edited" }));
  expect(await space.get("entries", note.id)).toMatchObject({ collapsed: true, text: "edited" });

  await entryActions.setCollapsed(note.id, false);
  expect(await space.get("entries", note.id)).toMatchObject({ collapsed: false });
});

test("indentEntry unfolds a folded note it nests under", async () => {
  const parent = entry({ sortKey: "a0", collapsed: true });
  const second = entry({ sortKey: "a1" });
  await insertAll([parent, second]);

  await entryActions.indentEntry(second.id);

  expect(await space.get("entries", second.id)).toMatchObject({ parentId: parent.id });
  expect(await space.get("entries", parent.id)).toMatchObject({ collapsed: false });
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

  await entryActions.moveEntry(
    moving.id,
    { kind: "root", date: new Date(2026, 7, 31), period: "week" },
    [target.id, moving.id],
  );

  const moved = await space.get("entries", moving.id);
  expect(moved).toMatchObject({ date: "2026-08-31", period: "week" });
  expect(moved && moved.sortKey > target.sortKey).toBe(true);
});

test("moveEntry refiles the whole tree with its root", async () => {
  const root = entry();
  const child = entry({ parentId: root.id });
  const grandchild = entry({ parentId: child.id });
  await insertAll([root, child, grandchild]);

  await entryActions.moveEntry(
    root.id,
    { kind: "root", date: new Date(2026, 8, 2), period: "day" },
    [root.id],
  );

  const filed = [await space.get("entries", child.id), await space.get("entries", grandchild.id)];
  expect(filed.map((row) => row?.date)).toEqual(["2026-09-02", "2026-09-02"]);
});

test("moveEntry nests an entry under another parent, filed with that parent", async () => {
  const parent = entry({ date: "2026-08-31", period: "week" });
  const sibling = entry({ date: "2026-08-31", period: "week", parentId: parent.id, sortKey: "a0" });
  const moving = entry();
  const movingChild = entry({ parentId: moving.id });
  await insertAll([parent, sibling, moving, movingChild]);

  await entryActions.moveEntry(moving.id, { kind: "child", parentId: parent.id }, [
    moving.id,
    sibling.id,
  ]);

  const moved = await space.get("entries", moving.id);
  expect(moved).toMatchObject({ parentId: parent.id, date: "2026-08-31", period: "week" });
  expect(moved && moved.sortKey < sibling.sortKey).toBe(true);
  expect(await space.get("entries", movingChild.id)).toMatchObject({
    parentId: moving.id,
    date: "2026-08-31",
    period: "week",
  });
});

test("moveEntry takes a child out to the top level", async () => {
  const root = entry({ sortKey: "a0" });
  const child = entry({ parentId: root.id });
  await insertAll([root, child]);

  await entryActions.moveEntry(child.id, { kind: "root", date: day, period: "day" }, [
    root.id,
    child.id,
  ]);

  const moved = await space.get("entries", child.id);
  expect(moved?.parentId).toBeNull();
  expect(moved && moved.sortKey > root.sortKey).toBe(true);
});

test("moveEntry refuses to nest an entry under its own descendant", async () => {
  const root = entry();
  const child = entry({ parentId: root.id });
  await insertAll([root, child]);

  await entryActions.moveEntry(root.id, { kind: "child", parentId: child.id }, [root.id]);

  expect(await space.get("entries", root.id)).toMatchObject({ parentId: null });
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
  await entryActions.updateEntry(row.id, (content) => ({ ...content, text: "buy oat milk" }));

  expect(await space.get("entries", row.id)).toMatchObject({ text: "buy oat milk", sortKey: "b0" });
});

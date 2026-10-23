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
    sortKey: "a0",
    parentId: null,
    pinned: false,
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
  expect(created).toMatchObject({ date: "2026-09-01", parentId: null, pinned: false });
  expect(created && created.sortKey > first.sortKey).toBe(true);
});

test("appendChildren adds entries after the parent's children, in order, filed with it", async () => {
  const parent = entry({ sortKey: "a0", date: "2026-09-01", pinned: true });
  const existing = entry({ sortKey: "a0", parentId: parent.id, date: parent.date });
  await insertAll([parent, existing]);

  await entryActions.appendChildren(parent.id, [
    { kind: "task", text: "Walk the dog", status: "incomplete" },
    { kind: "mood", text: "Frustrated", status: null },
  ]);

  const children = (await allEntries())
    .filter((row) => row.parentId === parent.id)
    .toSorted((left, right) => (left.sortKey < right.sortKey ? -1 : 1));
  expect(children.map((row) => row.text)).toEqual(["buy milk", "Walk the dog", "Frustrated"]);
  // Only a root is pinned; the children are filed with it, unpinned.
  expect(children[1]).toMatchObject({ kind: "task", date: "2026-09-01", pinned: false });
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

  await entryActions.splitEntry(
    task.id,
    "call mom",
    [
      { id: newEntryID(), content: { kind: "task", text: "and dad", status: "incomplete" } },
      { id: newEntryID(), content: { kind: "note", text: "pasted", status: null } },
    ],
    false,
  );

  expect(await textsInOrder()).toEqual(["call mom", "and dad", "pasted", "next"]);
  // The cut keeps the entry's own status; only its text changes.
  expect(await space.get("entries", task.id)).toMatchObject({ status: "complete" });
});

test("splitEntry files the parts beside a child, under the same parent", async () => {
  const parent = entry({ text: "parent", sortKey: "a0" });
  const child = entry({ text: "left right", sortKey: "a0", parentId: parent.id });
  await insertAll([parent, child]);
  const partId = newEntryID();

  // Split in Pinned, a child's parts still aren't pinned: only a root is.
  await entryActions.splitEntry(
    child.id,
    "left",
    [{ id: partId, content: { kind: "note", text: "right", status: null } }],
    true,
  );

  expect(await space.get("entries", partId)).toMatchObject({
    parentId: parent.id,
    date: child.date,
    pinned: false,
  });
});

test("splitEntry pins the parts split off a root in Pinned", async () => {
  const pinned = entry({ text: "left right", pinned: true });
  await insertAll([pinned]);
  const partId = newEntryID();

  await entryActions.splitEntry(
    pinned.id,
    "left",
    [{ id: partId, content: { kind: "note", text: "right", status: null } }],
    true,
  );

  expect(await space.get("entries", partId)).toMatchObject({ parentId: null, pinned: true });
});

test("splitEntry does nothing when the entry is gone", async () => {
  await entryActions.splitEntry(
    newEntryID(),
    "kept",
    [{ id: newEntryID(), content: { kind: "note", text: "part", status: null } }],
    false,
  );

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

test("createEntry pins a new root on its own day", async () => {
  await entryActions.createEntry({
    date: new Date(2026, 8, 3),
    content: { kind: "task", text: "plan", status: "incomplete" },
    parentId: null,
    pinned: true,
  });

  const [created] = await allEntries();
  expect(created).toMatchObject({ date: "2026-09-03", pinned: true, kind: "task" });
});

test("createEntry never pins a child", async () => {
  const parent = entry({ pinned: true });
  await insertAll([parent]);

  await entryActions.createEntry({
    date: day,
    content: { kind: "note", text: "under it", status: null },
    parentId: parent.id,
    pinned: true,
  });

  const child = (await allEntries()).find((row) => row.parentId === parent.id);
  expect(child).toMatchObject({ pinned: false });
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
  expect(outdented).toMatchObject({ parentId: null, date: first.date });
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

test("indentEntry unpins the entry, so a later outdent doesn't bring the pin back", async () => {
  const parent = entry({ sortKey: "a0" });
  const second = entry({ sortKey: "a1", pinned: true });
  await insertAll([parent, second]);

  await entryActions.indentEntry(second.id);
  await entryActions.outdentEntry(second.id);

  expect(await space.get("entries", second.id)).toMatchObject({ parentId: null, pinned: false });
});

test("outdentEntry unpins a child pinned on another device while it was nested", async () => {
  const parent = entry({ sortKey: "a0" });
  // Field-by-field sync can leave a pin from one device on a row another nested.
  const child = entry({ parentId: parent.id, pinned: true });
  await insertAll([parent, child]);

  await entryActions.outdentEntry(child.id);

  expect(await space.get("entries", child.id)).toMatchObject({ parentId: null, pinned: false });
});

test("setPinned pins and unpins a root but leaves a child alone", async () => {
  const root = entry();
  const child = entry({ parentId: root.id });
  await insertAll([root, child]);

  await entryActions.setPinned(root.id, true);
  await entryActions.setPinned(child.id, true);
  expect(await space.get("entries", root.id)).toMatchObject({ pinned: true });
  expect(await space.get("entries", child.id)).toMatchObject({ pinned: false });

  await entryActions.setPinned(root.id, false);
  expect(await space.get("entries", root.id)).toMatchObject({ pinned: false });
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

test("moveEntry files an entry under another day, keeping its pin", async () => {
  const moving = entry({ sortKey: "a0", pinned: true });
  const target = entry({ date: "2026-08-31", sortKey: "a0" });
  await insertAll([moving, target]);

  await entryActions.moveEntry(moving.id, { kind: "day", date: new Date(2026, 7, 31) }, [
    target.id,
    moving.id,
  ]);

  const moved = await space.get("entries", moving.id);
  expect(moved).toMatchObject({ date: "2026-08-31", pinned: true });
  expect(moved && moved.sortKey > target.sortKey).toBe(true);
});

test("moveEntry onto Pinned pins an entry where it is", async () => {
  const moving = entry({ sortKey: "a3" });
  await insertAll([moving]);

  await entryActions.moveEntry(moving.id, { kind: "pinned" }, [moving.id]);

  expect(await space.get("entries", moving.id)).toEqual({ ...moving, pinned: true });
});

test("moveEntry onto Pinned lifts a child to the end of its day's top level", async () => {
  const root = entry({ sortKey: "a0" });
  const child = entry({ parentId: root.id, sortKey: "a0" });
  await insertAll([root, child]);

  await entryActions.moveEntry(child.id, { kind: "pinned" }, [child.id]);

  const moved = await space.get("entries", child.id);
  expect(moved).toMatchObject({ parentId: null, pinned: true, date: root.date });
  expect(moved && moved.sortKey > root.sortKey).toBe(true);
});

test("moveEntry refiles the whole tree with its root", async () => {
  const root = entry();
  const child = entry({ parentId: root.id });
  const grandchild = entry({ parentId: child.id });
  await insertAll([root, child, grandchild]);

  await entryActions.moveEntry(root.id, { kind: "day", date: new Date(2026, 8, 2) }, [root.id]);

  const filed = [await space.get("entries", child.id), await space.get("entries", grandchild.id)];
  expect(filed.map((row) => row?.date)).toEqual(["2026-09-02", "2026-09-02"]);
});

test("moveEntry nests an entry under another parent, filed with that parent and unpinned", async () => {
  const parent = entry({ date: "2026-08-31" });
  const sibling = entry({ date: "2026-08-31", parentId: parent.id, sortKey: "a0" });
  const moving = entry({ pinned: true });
  const movingChild = entry({ parentId: moving.id });
  await insertAll([parent, sibling, moving, movingChild]);

  await entryActions.moveEntry(moving.id, { kind: "child", parentId: parent.id }, [
    moving.id,
    sibling.id,
  ]);

  const moved = await space.get("entries", moving.id);
  expect(moved).toMatchObject({ parentId: parent.id, date: "2026-08-31", pinned: false });
  expect(moved && moved.sortKey < sibling.sortKey).toBe(true);
  expect(await space.get("entries", movingChild.id)).toMatchObject({
    parentId: moving.id,
    date: "2026-08-31",
  });
});

test("moveEntry takes a child out to the top level", async () => {
  const root = entry({ sortKey: "a0" });
  const child = entry({ parentId: root.id });
  await insertAll([root, child]);

  await entryActions.moveEntry(child.id, { kind: "day", date: day }, [root.id, child.id]);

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

test("moveEntryToDay files a tree last on another day", async () => {
  const root = entry({ sortKey: "a0" });
  const child = entry({ parentId: root.id });
  const grandchild = entry({ parentId: child.id });
  const alreadyThere = entry({ date: "2026-09-04", sortKey: "a5" });
  await insertAll([root, child, grandchild, alreadyThere]);

  await entryActions.moveEntryToDay(root.id, new Date(2026, 8, 4));

  const moved = await space.get("entries", root.id);
  expect(moved).toMatchObject({ date: "2026-09-04", parentId: null });
  expect(moved && moved.sortKey > alreadyThere.sortKey).toBe(true);
  const nested = [await space.get("entries", child.id), await space.get("entries", grandchild.id)];
  expect(nested).toMatchObject([
    { date: "2026-09-04", parentId: root.id },
    { date: "2026-09-04", parentId: child.id },
  ]);
});

test("moveEntryToDay keeps a pinned entry pinned", async () => {
  const pinned = entry({ pinned: true });
  await space.insert("entries", pinned);

  await entryActions.moveEntryToDay(pinned.id, new Date(2026, 8, 2));

  expect(await space.get("entries", pinned.id)).toMatchObject({ date: "2026-09-02", pinned: true });
});

test("moveEntryToDay leaves a child with its root", async () => {
  const root = entry();
  const child = entry({ parentId: root.id });
  await insertAll([root, child]);

  await entryActions.moveEntryToDay(child.id, new Date(2026, 8, 4));

  expect(await space.get("entries", child.id)).toEqual(child);
});

test("moveEntryToDay keeps an entry's place when it is already on that day", async () => {
  const first = entry({ sortKey: "a0" });
  const second = entry({ sortKey: "a1" });
  await insertAll([first, second]);

  await entryActions.moveEntryToDay(first.id, day);

  expect(await space.get("entries", first.id)).toEqual(first);
});

test("createEntry files a child with its parent, not the date it was written on", async () => {
  const parent = entry({ date: "2026-08-23", kind: "task", status: "incomplete" });
  await space.insert("entries", parent);

  await entryActions.createEntry({
    date: new Date(2026, 8, 1),
    content: { kind: "note", text: "child", status: null },
    parentId: parent.id,
  });

  const child = (await allEntries()).find((row) => row.text === "child");
  expect(child).toMatchObject({ date: "2026-08-23", parentId: parent.id });
});

test("updateEntry writes only content, leaving placement changed elsewhere intact", async () => {
  const row = entry({ kind: "task", status: "incomplete" });
  await space.insert("entries", row);

  // Another device moves the row while this one still holds the old copy.
  await space.update("entries", row.id, { sortKey: "b0" });
  await entryActions.updateEntry(row.id, (content) => ({ ...content, text: "buy oat milk" }));

  expect(await space.get("entries", row.id)).toMatchObject({ text: "buy oat milk", sortKey: "b0" });
});

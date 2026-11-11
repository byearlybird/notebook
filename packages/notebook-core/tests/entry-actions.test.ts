import { afterEach, beforeEach, expect, test } from "vite-plus/test";
import { createEntryActions } from "../src/entries/entry-actions";
import type { EntryActions } from "../src/entries/entry-actions";
import { compareEntries } from "../src/entries/entry-model";
import { newEntryID } from "../src/entries/entry-schema";
import type { Entry } from "../src/entries/entry-schema";
import { dayKey, insertAll, nextEntryID, openTestNotebook } from "../src/testing";
import type { TestNotebook } from "../src/testing";

let space: TestNotebook;
let entryActions: EntryActions;

beforeEach(async () => {
  space = await openTestNotebook();
  entryActions = createEntryActions(space);
});

afterEach(() => space.close());

async function allEntries(): Promise<Entry[]> {
  return await space.query("entries");
}

async function stored(id: Entry["id"]): Promise<Entry | undefined> {
  return space.get("entries", id);
}

function entry(overrides: Partial<Entry> = {}): Entry {
  return {
    id: nextEntryID(),
    text: "buy milk",
    createdAt: "2026-09-01T10:00:00.000Z",
    date: dayKey("2026-09-01"),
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
const note = (text: string) => ({ kind: "note", text, status: null }) as const;

test("appendChildren adds entries after the parent's children, in order, filed with it", async () => {
  const parent = entry({ date: dayKey("2026-09-01"), pinned: true });
  const existing = entry({ parentId: parent.id, date: parent.date });
  await insertAll(space, [parent, existing]);

  await entryActions.appendChildren(parent.id, [
    { kind: "task", text: "Walk the dog", status: "incomplete" },
    { kind: "note", text: "Frustrated", status: null },
  ]);

  const children = (await allEntries())
    .filter((row) => row.parentId === parent.id)
    .toSorted(compareEntries);
  expect(children.map((row) => row.text)).toEqual(["buy milk", "Walk the dog", "Frustrated"]);
  expect(children[1]).toMatchObject({ kind: "task", date: dayKey("2026-09-01"), pinned: false });
});

test("appendChildren does nothing once the parent is gone", async () => {
  await entryActions.appendChildren(newEntryID(), [note("Fine")]);
  expect(await allEntries()).toEqual([]);
});

test("updateEntry writes only content, leaving placement changed elsewhere intact", async () => {
  const row = entry({ kind: "task", status: "incomplete" });
  await insertAll(space, [row]);

  // Another device moves the row while this one still holds the old copy.
  await space.update("entries", row.id, { sortKey: "b0" });
  await entryActions.updateEntry(row.id, (content) => ({ ...content, text: "buy oat milk" }));

  expect(await stored(row.id)).toMatchObject({ text: "buy oat milk", sortKey: "b0" });
});

test("deleteEntry deletes an entry, unless it has children", async () => {
  const doomed = entry({ text: "Typo" });
  const parent = entry({ text: "Project" });
  const child = entry({ parentId: parent.id });
  await insertAll(space, [doomed, parent, child]);

  await entryActions.deleteEntry(doomed.id);
  await entryActions.deleteEntry(parent.id);

  expect((await allEntries()).map((row) => row.id).toSorted()).toEqual(
    [parent.id, child.id].toSorted(),
  );
});

test("setCollapsed folds and unfolds an entry, leaving its content alone", async () => {
  const folded = entry();
  await insertAll(space, [folded]);

  await entryActions.setCollapsed(folded.id, true);
  await entryActions.updateEntry(folded.id, (content) => ({ ...content, text: "edited" }));
  expect(await stored(folded.id)).toMatchObject({ collapsed: true, text: "edited" });

  await entryActions.setCollapsed(folded.id, false);
  expect(await stored(folded.id)).toMatchObject({ collapsed: false });
});

test("setPinned pins and unpins a root but leaves a child alone", async () => {
  const root = entry();
  const child = entry({ parentId: root.id });
  await insertAll(space, [root, child]);

  await entryActions.setPinned(root.id, true);
  await entryActions.setPinned(child.id, true);
  expect(await stored(root.id)).toMatchObject({ pinned: true });
  expect(await stored(child.id)).toMatchObject({ pinned: false });

  await entryActions.setPinned(root.id, false);
  expect(await stored(root.id)).toMatchObject({ pinned: false });
});

test("indentEntry nests under the previous sibling, unfolding it and unpinning the entry", async () => {
  const first = entry({ sortKey: "a0", collapsed: true });
  const second = entry({ sortKey: "a1", pinned: true });
  await insertAll(space, [first, second]);

  await entryActions.indentEntry(second.id);
  expect(await stored(second.id)).toMatchObject({ parentId: first.id, pinned: false });
  expect(await stored(first.id)).toMatchObject({ collapsed: false });
});

test("indenting twice in a row nests under the latest placement", async () => {
  const first = entry({ sortKey: "a0" });
  const second = entry({ sortKey: "a1" });
  const third = entry({ sortKey: "a2" });
  await insertAll(space, [first, second, third]);

  // Fired without awaiting, as keyboard handlers do.
  await Promise.all([entryActions.indentEntry(second.id), entryActions.indentEntry(third.id)]);

  expect(await stored(third.id)).toMatchObject({ parentId: first.id });
});

test("moveEntry files an entry and its tree under another day, keeping its pin", async () => {
  const moving = entry({ pinned: true });
  const child = entry({ parentId: moving.id });
  const grandchild = entry({ parentId: child.id });
  const target = entry({ date: dayKey("2026-08-31") });
  await insertAll(space, [moving, child, grandchild, target]);

  await entryActions.moveEntry(moving.id, { kind: "day", date: new Date(2026, 7, 31) }, [
    target.id,
    moving.id,
  ]);

  const moved = await stored(moving.id);
  expect(moved).toMatchObject({ date: dayKey("2026-08-31"), pinned: true });
  expect(moved && moved.sortKey > target.sortKey).toBe(true);
  expect(await stored(child.id)).toMatchObject({ date: dayKey("2026-08-31") });
  expect(await stored(grandchild.id)).toMatchObject({ date: dayKey("2026-08-31") });
});

test("moveEntry onto Pinned pins a root where it is and lifts a child to the end of its day's top level", async () => {
  const root = entry({ sortKey: "a3" });
  const child = entry({ parentId: root.id });
  await insertAll(space, [root, child]);

  await entryActions.moveEntry(root.id, { kind: "pinned" }, [root.id]);
  expect(await stored(root.id)).toEqual({ ...root, pinned: true });

  await entryActions.moveEntry(child.id, { kind: "pinned" }, [child.id]);
  const lifted = await stored(child.id);
  expect(lifted).toMatchObject({ parentId: null, pinned: true, date: root.date });
  expect(lifted && lifted.sortKey > root.sortKey).toBe(true);
});

test("moveEntry nests an entry under another parent, filed with that parent and unpinned, its tree along", async () => {
  const parent = entry({ date: dayKey("2026-08-31") });
  const sibling = entry({ date: dayKey("2026-08-31"), parentId: parent.id });
  const moving = entry({ pinned: true });
  const movingChild = entry({ parentId: moving.id });
  await insertAll(space, [parent, sibling, moving, movingChild]);

  await entryActions.moveEntry(moving.id, { kind: "child", parentId: parent.id }, [
    moving.id,
    sibling.id,
  ]);

  const moved = await stored(moving.id);
  expect(moved).toMatchObject({ parentId: parent.id, date: dayKey("2026-08-31"), pinned: false });
  expect(moved && moved.sortKey < sibling.sortKey).toBe(true);
  expect(await stored(movingChild.id)).toMatchObject({
    parentId: moving.id,
    date: dayKey("2026-08-31"),
  });
});

test("moveEntry takes a child out to the top level", async () => {
  const root = entry();
  const child = entry({ parentId: root.id });
  await insertAll(space, [root, child]);

  await entryActions.moveEntry(child.id, { kind: "day", date: day }, [root.id, child.id]);

  const moved = await stored(child.id);
  expect(moved?.parentId).toBeNull();
  expect(moved && moved.sortKey > root.sortKey).toBe(true);
});

test("moveEntry refuses to nest an entry under its own descendant", async () => {
  const root = entry();
  const child = entry({ parentId: root.id });
  await insertAll(space, [root, child]);

  await entryActions.moveEntry(root.id, { kind: "child", parentId: child.id }, [root.id]);

  expect(await stored(root.id)).toMatchObject({ parentId: null });
});

test("moveEntryToDay files a tree last on another day, keeping its pin", async () => {
  const root = entry({ pinned: true });
  const child = entry({ parentId: root.id });
  const grandchild = entry({ parentId: child.id });
  const alreadyThere = entry({ date: dayKey("2026-09-04"), sortKey: "a5" });
  await insertAll(space, [root, child, grandchild, alreadyThere]);

  await entryActions.moveEntryToDay(root.id, new Date(2026, 8, 4));

  const moved = await stored(root.id);
  expect(moved).toMatchObject({ date: dayKey("2026-09-04"), parentId: null, pinned: true });
  expect(moved && moved.sortKey > alreadyThere.sortKey).toBe(true);
  expect([await stored(child.id), await stored(grandchild.id)]).toMatchObject([
    { date: dayKey("2026-09-04"), parentId: root.id },
    { date: dayKey("2026-09-04"), parentId: child.id },
  ]);
});

test("moveEntryToDay does nothing to a child, which stays with its root, or to an entry already on that day", async () => {
  const first = entry({ sortKey: "a0" });
  const second = entry({ sortKey: "a1" });
  const child = entry({ parentId: first.id });
  await insertAll(space, [first, second, child]);

  await entryActions.moveEntryToDay(child.id, new Date(2026, 8, 4));
  await entryActions.moveEntryToDay(first.id, day);

  expect(await stored(child.id)).toEqual(child);
  expect(await stored(first.id)).toEqual(first);
});

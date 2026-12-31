import { afterEach, beforeEach, expect, test } from "bun:test";
import type { EntryActions } from "../src/libs/entries/entry-actions";
import { compareEntries } from "../src/libs/entries/entry-model";
import type { Entry } from "../src/libs/entries/entry-schema";
import { piecesOf, richText } from "../src/libs/entries/rich-text";
import type { RichText } from "../src/libs/entries/rich-text";
import { dayKey, insertAll, notebookActions, openTestNotebook, placement } from "./testing";
import type { TestNotebook } from "./testing";

let space: TestNotebook;
let entryActions: EntryActions;

beforeEach(async () => {
  space = await openTestNotebook();
  entryActions = notebookActions(space);
});

afterEach(() => space.close());

async function allEntries(): Promise<Entry[]> {
  return await space.query("entries");
}

async function textsInOrder(): Promise<string[]> {
  return (await allEntries()).toSorted(compareEntries).map((row) => row.text);
}

async function stored(id: Entry["id"]): Promise<Entry | undefined> {
  return space.get("entries", id);
}

function entry(overrides: Partial<Entry> = {}): Entry {
  return {
    ...placement(),
    text: "buy milk",
    kind: "note",
    status: null,
    ...overrides,
  } as Entry;
}

const day = new Date(2026, 8, 1);
const note = (text: string) => ({ kind: "note", text, status: null }) as const;

test("createEntry places a root at the end, at the start, or right after a chosen sibling", async () => {
  const one = entry({ text: "one", sortKey: "a0" });
  await insertAll(space, [one, entry({ text: "two", sortKey: "a1" })]);

  await entryActions.createEntry({ date: day, content: note("last"), parentId: null });
  await entryActions.createEntry({
    date: day,
    content: note("first"),
    parentId: null,
    position: { kind: "start" },
  });
  await entryActions.createEntry({
    date: day,
    content: note("after one"),
    parentId: null,
    position: { kind: "after", entryId: one.id },
  });

  expect(await textsInOrder()).toEqual(["first", "one", "after one", "two", "last"]);
});

test("createEntry stores a root under the caller's id, on its day", async () => {
  const id = crypto.randomUUID();

  await entryActions.createEntry({
    date: new Date(2026, 8, 3),
    content: { kind: "task", text: "plan", status: "incomplete" },
    parentId: null,
    id,
  });

  expect(await stored(id)).toMatchObject({ date: dayKey("2026-09-03"), kind: "task" });
});

test("createEntry files a child with its parent, not the day it was written on", async () => {
  const parent = entry({ date: dayKey("2026-08-23"), pinned: true });
  await insertAll(space, [parent]);

  await entryActions.createEntry({
    date: day,
    content: note("child"),
    parentId: parent.id,
  });

  const child = (await allEntries()).find((row) => row.text === "child");
  expect(child).toMatchObject({ date: dayKey("2026-08-23"), parentId: parent.id, pinned: false });
});

test("splitEntry keeps the head of the text and files the parts right after it, in order", async () => {
  const task = entry({ kind: "task", status: "complete", text: "call mom and dad", sortKey: "a0" });
  await insertAll(space, [task, entry({ text: "next", sortKey: "a1" })]);

  await entryActions.splitEntry(task.id, { text: "call mom", task: null }, [
    {
      id: crypto.randomUUID(),
      content: { kind: "task", text: "and dad", status: "incomplete" },
      parentId: null,
    },
    { id: crypto.randomUUID(), content: note("pasted"), parentId: null },
  ]);

  expect(await textsInOrder()).toEqual(["call mom", "and dad", "pasted", "next"]);
  expect(await stored(task.id)).toMatchObject({ status: "complete" });
});

test("splitEntry does nothing when the entry is gone", async () => {
  await entryActions.splitEntry(crypto.randomUUID(), { text: "kept", task: null }, [
    { id: crypto.randomUUID(), content: note("part"), parentId: null },
  ]);

  expect(await allEntries()).toEqual([]);
});

test("splitEntry nests parts under the entry, ahead of its children, and under other parts", async () => {
  const parent = entry({ text: "shop for", sortKey: "a0", collapsed: true });
  const child = entry({ text: "old child", sortKey: "a0", parentId: parent.id });
  await insertAll(space, [parent, child]);
  const [first, sibling, nested] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];

  await entryActions.splitEntry(parent.id, { text: "shop", task: "complete" }, [
    { id: first, content: note("new child"), parentId: parent.id },
    { id: sibling, content: note("sibling"), parentId: null },
    { id: nested, content: note("nested"), parentId: sibling },
  ]);

  expect(await stored(parent.id)).toMatchObject({
    kind: "task",
    status: "complete",
    text: "shop",
    collapsed: false,
  });
  const under = (await allEntries())
    .filter((row) => row.parentId === parent.id)
    .toSorted(compareEntries);
  expect(under.map((row) => row.text)).toEqual(["new child", "old child"]);
  expect(await stored(sibling)).toMatchObject({ parentId: null, date: parent.date });
  expect(await stored(nested)).toMatchObject({ parentId: sibling, date: parent.date });
});

test("mergeNextEntry sets the text as last typed with the next entry's after it, and removes that entry", async () => {
  const kept = entry({ text: "buy", sortKey: "a0" });
  const next = entry({ text: "eggs", sortKey: "a1" });
  await insertAll(space, [kept, next]);

  await entryActions.mergeNextEntry(kept.id, next.id, { text: "buy milk and " });

  expect(await allEntries()).toEqual([{ ...kept, text: "buy milk and eggs" }]);
});

test("mergeNextEntry changes nothing when the next entry is gone", async () => {
  const kept = entry({ text: "buy" });
  await insertAll(space, [kept]);

  await entryActions.mergeNextEntry(kept.id, crypto.randomUUID(), { text: "buy milk" });

  expect(await allEntries()).toEqual([kept]);
});

test("deleteEntries deletes a tree selected whole, and keeps an entry with a child that isn't", async () => {
  const whole = entry({ text: "whole", sortKey: "a0" });
  const wholeChild = entry({ text: "whole child", parentId: whole.id });
  const partial = entry({ text: "partial", sortKey: "a1" });
  const picked = entry({ text: "picked child", sortKey: "a0", parentId: partial.id });
  const spared = entry({ text: "spared child", sortKey: "a1", parentId: partial.id });
  await insertAll(space, [whole, wholeChild, partial, picked, spared]);

  await entryActions.deleteEntries([whole.id, wholeChild.id, partial.id, picked.id]);

  expect((await allEntries()).map((row) => row.text).toSorted()).toEqual([
    "partial",
    "spared child",
  ]);
});

test("mergeEntry appends the text as last typed to another entry and removes it", async () => {
  const into = entry({ kind: "task", status: "incomplete", text: "buy milk", sortKey: "a0" });
  const merged = entry({ text: " and", sortKey: "a1" });
  await insertAll(space, [into, merged]);

  await entryActions.mergeEntry(merged.id, into.id, { text: " and eggs" });

  expect(await allEntries()).toEqual([{ ...into, text: "buy milk and eggs" }]);
});

test("mergeEntry leaves the entry alone when the one it would join is gone", async () => {
  const kept = entry({ text: "kept" });
  await insertAll(space, [kept]);

  await entryActions.mergeEntry(kept.id, crypto.randomUUID(), { text: kept.text });

  expect(await allEntries()).toEqual([kept]);
});

test("updateEntry writes only content, leaving placement changed elsewhere intact", async () => {
  const row = entry({ kind: "task", status: "incomplete" });
  await insertAll(space, [row]);

  await space.update("entries", row.id, { sortKey: "b0" });
  await entryActions.updateEntry(row.id, [{ kind: "setText", text: "buy oat milk" }]);

  expect(await stored(row.id)).toMatchObject({ text: "buy oat milk", sortKey: "b0" });
});

test("an entry without children is deleted, whether cleared or deleted outright", async () => {
  const cleared = entry({ text: "" });
  const doomed = entry({ text: "Typo" });
  const other = entry();
  await insertAll(space, [cleared, doomed, other]);

  await entryActions.deleteEmptyEntry(cleared.id);
  await entryActions.deleteEntry(doomed.id);

  expect((await allEntries()).map((row) => row.id)).toEqual([other.id]);
});

test("an entry with children is never deleted: clearing it keeps it empty, deleting it does nothing", async () => {
  const parent = entry({ text: "Project" });
  const child = entry({ parentId: parent.id });
  await insertAll(space, [parent, child]);

  await entryActions.deleteEntry(parent.id);
  expect(await stored(parent.id)).toMatchObject({ text: "Project" });

  await entryActions.deleteEmptyEntry(parent.id);
  expect(await stored(parent.id)).toMatchObject({ text: "" });
  expect(await stored(child.id)).toMatchObject({ parentId: parent.id });
});

test("setCollapsed folds and unfolds an entry, leaving its content alone", async () => {
  const folded = entry();
  await insertAll(space, [folded]);

  await entryActions.setCollapsed(folded.id, true);
  await entryActions.updateEntry(folded.id, [{ kind: "setText", text: "edited" }]);
  expect(await stored(folded.id)).toMatchObject({ collapsed: true, text: "edited" });

  await entryActions.setCollapsed(folded.id, false);
  expect(await stored(folded.id)).toMatchObject({ collapsed: false });
});

test("setPinned pins and unpins a root but leaves a child alone", async () => {
  const root = entry();
  const child = entry({ parentId: root.id });
  await insertAll(space, [root, child]);

  await entryActions.setPinned([root.id], true);
  await entryActions.setPinned([child.id], true);
  expect(await stored(root.id)).toMatchObject({ pinned: true });
  expect(await stored(child.id)).toMatchObject({ pinned: false });

  await entryActions.setPinned([root.id], false);
  expect(await stored(root.id)).toMatchObject({ pinned: false });
});

test("indentEntry nests under the previous sibling, unfolding it; outdentEntry files the entry right after it; each says whether it moved", async () => {
  const first = entry({ sortKey: "a0", collapsed: true });
  const second = entry({ sortKey: "a1" });
  await insertAll(space, [first, second]);

  expect(await entryActions.indentEntry(first.id)).toBe(false);
  expect(await entryActions.outdentEntry(first.id)).toBe(false);

  expect(await entryActions.indentEntry(second.id)).toBe(true);
  expect(await stored(second.id)).toMatchObject({ parentId: first.id });
  expect(await stored(first.id)).toMatchObject({ collapsed: false });

  expect(await entryActions.outdentEntry(second.id)).toBe(true);
  const outdented = await stored(second.id);
  expect(outdented).toMatchObject({ parentId: null, date: first.date });
  expect(outdented && outdented.sortKey > first.sortKey).toBe(true);
});

test("nestEntries keeps entries in order, nested together or lifted out together", async () => {
  const [parent, one, two] = ["parent", "one", "two"].map((text, index) =>
    entry({ text, sortKey: `a${index}` }),
  ) as [Entry, Entry, Entry];
  await insertAll(space, [parent, one, two]);

  await entryActions.nestEntries([one.id, two.id], "in");
  expect(await stored(one.id)).toMatchObject({ parentId: parent.id });
  expect(await stored(two.id)).toMatchObject({ parentId: parent.id });

  await entryActions.nestEntries([two.id, one.id], "out");
  expect(await stored(two.id)).toMatchObject({ parentId: null });
  expect(await textsInOrder()).toEqual(["parent", "one", "two"]);
});

test("setStatuses changes every task and leaves a note a note", async () => {
  const task = entry({ kind: "task", status: "incomplete" });
  const other = entry();
  await insertAll(space, [task, other]);

  await entryActions.setStatuses([task.id, other.id], "complete");
  expect(await stored(task.id)).toMatchObject({ kind: "task", status: "complete" });
  expect(await stored(other.id)).toMatchObject({ kind: "note", status: null });
});

test("reorderEntry moves an entry one place among its siblings, and leaves it at either end", async () => {
  const parent = entry({ text: "parent", sortKey: "a0" });
  const one = entry({ text: "one", sortKey: "a1" });
  await insertAll(space, [
    parent,
    entry({ text: "child", sortKey: "a0", parentId: parent.id }),
    one,
    entry({ text: "two", sortKey: "a2" }),
    entry({ text: "another day", sortKey: "a3", date: dayKey("2026-09-02") }),
  ]);
  const roots = async () =>
    (await allEntries())
      .filter((row) => row.parentId === null && row.date === one.date)
      .toSorted(compareEntries)
      .map((row) => row.text);

  // Pressed twice without waiting, as a held key does.
  await Promise.all([
    entryActions.reorderEntry(parent.id, 1),
    entryActions.reorderEntry(parent.id, 1),
  ]);
  expect(await roots()).toEqual(["one", "two", "parent"]);

  await entryActions.reorderEntry(parent.id, 1);
  await entryActions.reorderEntry(one.id, -1);
  expect(await roots()).toEqual(["one", "two", "parent"]);

  await entryActions.reorderEntry(parent.id, -1);
  expect(await roots()).toEqual(["one", "parent", "two"]);
});

test("nesting unpins an entry, and outdenting never brings a pin back, even one synced while nested", async () => {
  const parent = entry({ sortKey: "a0" });
  const second = entry({ sortKey: "a1", pinned: true });
  await insertAll(space, [parent, second]);

  await entryActions.indentEntry(second.id);
  expect(await stored(second.id)).toMatchObject({ parentId: parent.id, pinned: false });

  // Field-by-field sync can leave a pin from one device on a row another nested.
  await space.update("entries", second.id, { pinned: true });
  await entryActions.outdentEntry(second.id);
  expect(await stored(second.id)).toMatchObject({ parentId: null, pinned: false });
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

test("moveEntriesToDay files each last on the day in the order given, passing over a child", async () => {
  const older = entry({ date: dayKey("2026-09-01") });
  const newer = entry({ date: dayKey("2026-09-02") });
  const child = entry({ parentId: newer.id, date: dayKey("2026-09-02") });
  const alreadyThere = entry({ date: dayKey("2026-09-04"), sortKey: "a5" });
  await insertAll(space, [older, newer, child, alreadyThere]);

  await entryActions.moveEntriesToDay([newer.id, child.id, older.id], new Date(2026, 8, 4));

  const [movedNewer, movedOlder] = [await stored(newer.id), await stored(older.id)];
  expect([movedNewer?.date, movedOlder?.date]).toEqual([
    dayKey("2026-09-04"),
    dayKey("2026-09-04"),
  ]);
  expect(alreadyThere.sortKey < (movedNewer?.sortKey ?? "")).toBe(true);
  expect((movedNewer?.sortKey ?? "") < (movedOlder?.sortKey ?? "")).toBe(true);
  expect(await stored(child.id)).toMatchObject({ parentId: newer.id, date: dayKey("2026-09-04") });
});

const buyMilk = richText([{ text: "buy " }, { text: "milk", bold: true }]);

async function lookOf(id: Entry["id"]): Promise<RichText["pieces"]> {
  return piecesOf((await stored(id))!);
}

test("formatting is stored beside the text, and taking it off takes it out of what is stored", async () => {
  const row = entry();
  await insertAll(space, [row]);

  await entryActions.updateEntry(row.id, [{ kind: "setText", ...buyMilk }]);
  expect((await stored(row.id))?.text).toBe("buy milk");
  expect(await lookOf(row.id)).toEqual([{ text: "buy " }, { text: "milk", bold: true }]);

  await entryActions.updateEntry(row.id, [{ kind: "setKind", entryKind: "task" }]);
  expect(await lookOf(row.id)).toEqual([{ text: "buy " }, { text: "milk", bold: true }]);

  await entryActions.updateEntry(row.id, [{ kind: "setText", text: "buy milk" }]);
  expect(await lookOf(row.id)).toEqual([{ text: "buy milk" }]);
});

test("text an older app wrote over a formatted entry is kept, plain, through a later edit", async () => {
  const row = entry({ ...buyMilk });
  await insertAll(space, [row]);

  await space.update("entries", row.id, { text: "buy oat milk" });
  expect(await lookOf(row.id)).toEqual([{ text: "buy oat milk" }]);

  await entryActions.updateEntry(row.id, [{ kind: "setKind", entryKind: "task" }]);
  expect(await stored(row.id)).toMatchObject({ text: "buy oat milk", pieces: null });
});

test("a plain entry never gains the formatting field", async () => {
  await entryActions.createEntry({ date: day, content: note("plain"), parentId: null });
  const [row] = await allEntries();
  await entryActions.updateEntry(row!.id, [{ kind: "setText", text: "plain still" }]);

  expect(await stored(row!.id)).not.toHaveProperty("pieces");
});

test("splitting and joining rows keeps the formatting of both", async () => {
  const row = entry({ ...buyMilk });
  await insertAll(space, [row]);
  const newId = crypto.randomUUID();
  const mi = richText([{ text: "buy " }, { text: "mi", bold: true }]);
  const lk = richText([{ text: "lk", bold: true }]);

  await entryActions.splitEntry(row.id, { ...mi, task: null }, [
    { id: newId, content: { kind: "note", ...lk, status: null }, parentId: null },
  ]);
  expect(await lookOf(row.id)).toEqual([{ text: "buy " }, { text: "mi", bold: true }]);
  expect(await lookOf(newId)).toEqual([{ text: "lk", bold: true }]);

  await entryActions.mergeEntry(newId, row.id, lk);
  expect(await lookOf(row.id)).toEqual([{ text: "buy " }, { text: "milk", bold: true }]);
});

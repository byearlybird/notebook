import { afterEach, beforeEach, expect, test } from "bun:test";
import { compareEntries } from "../src/libs/entries/entry-model";
import { createEntryHistory } from "../src/libs/entries/entry-history";
import type { EntryHistory } from "../src/libs/entries/entry-history";
import type { Entry, EntryID } from "../src/libs/entries/entry-schema";
import type { EntryWrite } from "../src/libs/entries/entry-writes";
import {
  dayKey,
  insertAll,
  nextEntryID,
  notebookActions,
  openTestNotebook,
  placement,
} from "./testing";
import type { TestNotebook } from "./testing";

let space: TestNotebook;
let history: EntryHistory;

beforeEach(async () => {
  space = await openTestNotebook();
  history = createEntryHistory(notebookActions(space).applyEntryChanges, nextEntryID);
});

afterEach(() => space.close());

function note(text: string, overrides: Partial<Extract<Entry, { kind: "note" }>> = {}): Entry {
  return { ...placement(), text, kind: "note", status: null, ...overrides };
}

async function write(entryWrite: EntryWrite): Promise<void> {
  const written = notebookActions(space).writeEntries(entryWrite);
  history.record(written);
  await written;
}

const retype = (id: EntryID, text: string) =>
  write({ kind: "update", id, text: { text }, change: null });

/** Each entry's text in order, indented under its parent. */
async function outline(): Promise<string[]> {
  const entries = (await space.query("entries")).sort(compareEntries);
  const under = (parentId: EntryID | null, depth: number): string[] =>
    entries
      .filter((entry) => entry.parentId === parentId)
      .flatMap((entry) => ["  ".repeat(depth) + entry.text, ...under(entry.id, depth + 1)]);
  return under(null, 0);
}

test("edits to different entries are undone last first, and redone in order", async () => {
  const [milk, bread] = [note("milk", { sortKey: "a0" }), note("bread", { sortKey: "a1" })];
  await insertAll(space, [milk, bread]);
  await retype(milk.id, "oat milk");
  await retype(bread.id, "rye bread");

  await history.undo();
  expect(await outline()).toEqual(["oat milk", "bread"]);
  await history.undo();
  expect(await outline()).toEqual(["milk", "bread"]);
  expect(await history.undo()).toEqual([]);
  await history.redo();
  await history.redo();
  expect(await outline()).toEqual(["oat milk", "rye bread"]);
});

test("a new edit leaves nothing to redo, but one that changes only the space around the text keeps it", async () => {
  const milk = note("milk");
  await insertAll(space, [milk]);
  await retype(milk.id, "oat milk");
  await history.undo();
  await retype(milk.id, "milk ");
  await history.redo();
  expect(await outline()).toEqual(["oat milk"]);

  await history.undo();
  await retype(milk.id, "soy milk");
  expect(await history.redo()).toEqual([]);
});

test("undo takes formatting off, and a task back to the note it was", async () => {
  const milk = note("milk");
  await insertAll(space, [milk]);
  const pieces = [{ text: "milk", bold: true as const }];
  await write({ kind: "update", id: milk.id, text: { text: "milk", pieces }, change: null });
  await write({
    kind: "update",
    id: milk.id,
    text: null,
    change: { kind: "setKind", entryKind: "task" },
  });

  await history.undo();
  expect(await space.get("entries", milk.id)).toMatchObject({ kind: "note", status: null, pieces });
  await history.undo();
  expect(await space.get("entries", milk.id)).toMatchObject({ text: "milk", pieces: null });
});

test("a split is undone and redone, and edits on either side of it with it", async () => {
  const plan = note("pack bags");
  const bags = nextEntryID();
  await insertAll(space, [plan]);
  await write({
    kind: "split",
    id: plan.id,
    keep: { text: "pack", task: null },
    parts: [{ id: bags, content: { kind: "note", status: null, text: "bags" }, parentId: plan.id }],
  });
  await retype(bags, "two bags");

  await history.undo();
  await history.undo();
  expect(await outline()).toEqual(["pack bags"]);
  await history.redo();
  await history.redo();
  expect(await outline()).toEqual(["pack", "  two bags"]);
  await history.undo();
  await history.undo();
  expect(await outline()).toEqual(["pack bags"]);
});

test("a deleted branch comes back whole and in place, with the edits before it still undoable", async () => {
  const [trip, after] = [note("trip", { sortKey: "a0" }), note("after", { sortKey: "a1" })];
  const pack = note("pack", { parentId: trip.id });
  const socks = note("socks", { parentId: pack.id });
  await insertAll(space, [trip, after, pack, socks]);
  await retype(pack.id, "pack light");
  await write({ kind: "deleteEntries", ids: [trip.id, pack.id, socks.id] });
  expect(await outline()).toEqual(["after"]);

  await history.undo();
  expect(await outline()).toEqual(["trip", "  pack light", "    socks", "after"]);
  await history.undo();
  expect(await outline()).toEqual(["trip", "  pack", "    socks", "after"]);
  await history.redo();
  await history.redo();
  expect(await outline()).toEqual(["after"]);
});

test("a merge is undone into the two rows it joined", async () => {
  const [one, two] = [note("one", { sortKey: "a0" }), note("two", { sortKey: "a1" })];
  await insertAll(space, [one, two]);
  await write({ kind: "merge", id: two.id, intoId: one.id, text: { text: "two" } });
  expect(await outline()).toEqual(["onetwo"]);
  await history.undo();
  expect(await outline()).toEqual(["one", "two"]);
});

test("a move to another day takes its children there and back", async () => {
  const trip = note("trip");
  const pack = note("pack", { parentId: trip.id });
  await insertAll(space, [trip, pack]);
  await write({ kind: "moveToDay", ids: [trip.id], date: new Date(2026, 8, 5) });
  expect((await space.get("entries", pack.id))?.date).toBe(dayKey("2026-09-05"));

  await history.undo();
  const dates = (await space.query("entries")).map((entry) => entry.date);
  expect(dates).toEqual([trip.date, trip.date]);
});

test("undo leaves what another device has changed since, and passes on to what it can undo", async () => {
  const [milk, bread] = [note("milk", { sortKey: "a0" }), note("bread", { sortKey: "a1" })];
  await insertAll(space, [milk, bread]);
  await retype(milk.id, "oat milk");
  await retype(bread.id, "rye bread");
  await space.update("entries", bread.id, { text: "bread rolls" });

  await history.undo();
  expect(await outline()).toEqual(["milk", "bread rolls"]);
});

test("a row isn't deleted by a redo that can't put its words back in the other", async () => {
  const [one, two] = [note("one", { sortKey: "a0" }), note("two", { sortKey: "a1" })];
  await insertAll(space, [one, two]);
  await write({ kind: "merge", id: two.id, intoId: one.id, text: { text: "two" } });
  await history.undo();
  await space.update("entries", one.id, { text: "one more" });

  await history.redo();
  expect(await outline()).toEqual(["one more", "two"]);
});

test("a row added here isn't deleted by an undo once it has children from elsewhere", async () => {
  const id = nextEntryID();
  await write({
    kind: "create",
    id,
    date: new Date(2026, 8, 1),
    content: { kind: "note", status: null, text: "trip" },
    parentId: null,
    position: { kind: "end" },
  });
  await insertAll(space, [note("pack", { parentId: id })]);

  await history.undo();
  expect(await outline()).toEqual(["trip", "  pack"]);
});

test("an entry isn't put back under one that has moved beneath it", async () => {
  const [trip, pack] = [note("trip"), note("pack", { sortKey: "a1" })];
  const nested = { ...pack, parentId: trip.id };
  await insertAll(space, [trip, nested]);
  await write({ kind: "outdent", id: pack.id });
  await space.update("entries", trip.id, { parentId: pack.id });

  await history.undo();
  expect(await outline()).toEqual(["pack", "  trip"]);
});

test("adding an empty row and leaving it is nothing to undo", async () => {
  const milk = note("milk");
  const id = nextEntryID();
  await insertAll(space, [milk]);
  await retype(milk.id, "oat milk");
  await write({
    kind: "create",
    id,
    date: new Date(2026, 8, 1),
    content: { kind: "note", status: null, text: "" },
    parentId: null,
    position: { kind: "end" },
  });
  await write({ kind: "deleteEmpty", id });

  await history.undo();
  expect(await outline()).toEqual(["milk"]);
});

test("a row emptied and left comes back with its words", async () => {
  const milk = note("milk");
  await insertAll(space, [milk]);
  await retype(milk.id, "");
  await write({ kind: "deleteEmpty", id: milk.id });

  await history.undo();
  expect(await outline()).toEqual(["milk"]);
});

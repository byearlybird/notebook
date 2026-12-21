import { afterEach, beforeEach, expect, test } from "vite-plus/test";
import type { Entry } from "../src/libs/entries/entry-schema";
import { findMatch, readSearchableEntries, searchEntries } from "../src/libs/entries/entry-search";
import { dayKey, insertAll, nextEntryID, openTestNotebook } from "./testing";
import type { TestNotebook } from "./testing";

let space: TestNotebook;

beforeEach(async () => {
  space = await openTestNotebook();
});

afterEach(() => space.close());

function note(text: string, overrides: Partial<Extract<Entry, { kind: "note" }>> = {}): Entry {
  return {
    id: nextEntryID(),
    text,
    createdAt: "2026-10-01T10:00:00.000Z",
    date: dayKey("2026-10-22"),
    sortKey: "a0",
    parentId: null,
    pinned: false,
    collapsed: false,
    kind: "note",
    status: null,
    ...overrides,
  };
}

async function found(search: string): Promise<string[]> {
  return searchEntries(await space.transaction(readSearchableEntries), search).map(
    ({ entry, parentText }) => (parentText ? `${parentText} > ${entry.text}` : entry.text),
  );
}

test("a search finds entries holding it anywhere in their text, ignoring case", async () => {
  await insertAll(space, [
    note("Call the Dentist", { sortKey: "a0" }),
    note("Buy groceries", { sortKey: "a1" }),
    note("dentistry notes", { sortKey: "a2" }),
  ]);

  expect(await found("dentist")).toEqual(["Call the Dentist", "dentistry notes"]);
  expect(await found("  THE DENT ")).toEqual(["Call the Dentist"]);
  expect(await found("plumber")).toEqual([]);
});

test("case is ignored beyond ASCII", async () => {
  await insertAll(space, [note("Trip to Zürich"), note("ÉCOLE run")]);

  expect(await found("ZÜRICH")).toEqual(["Trip to Zürich"]);
  expect(await found("école")).toEqual(["ÉCOLE run"]);
});

test("an empty search finds nothing", async () => {
  await insertAll(space, [note("Something")]);

  expect(await found("")).toEqual([]);
  expect(await found("   ")).toEqual([]);
});

test("results run newest day first, each day in the order it shows", async () => {
  const parent = note("project plan", { date: dayKey("2026-10-20"), sortKey: "a1" });
  await insertAll(space, [
    note("plan the old trip", { date: dayKey("2026-09-01") }),
    parent,
    note("plan step two", { date: dayKey("2026-10-20"), sortKey: "a0", parentId: parent.id }),
    note("first plan of the day", { date: dayKey("2026-10-20"), sortKey: "a0" }),
    note("plan for later", { date: dayKey("2026-11-03") }),
  ]);

  expect(await found("plan")).toEqual([
    "plan for later",
    "first plan of the day",
    "project plan",
    "project plan > plan step two",
    "plan the old trip",
  ]);
});

test("a match is found by its parent's text only when its own text matches", async () => {
  const parent = note("Holiday");
  await insertAll(space, [parent, note("book flights", { parentId: parent.id })]);

  expect(await found("holiday")).toEqual(["Holiday"]);
  expect(await found("flights")).toEqual(["Holiday > book flights"]);
});

test("a match's offsets mark it in the text as written", () => {
  expect(findMatch("Call the Dentist", "dentist")).toEqual({ start: 9, end: 16 });
  expect(findMatch("Call the Dentist", "plumber")).toBeNull();
});

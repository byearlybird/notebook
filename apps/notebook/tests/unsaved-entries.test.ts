import { expect, test } from "vite-plus/test";
import type { Entry } from "../src/entries/entry-schema";
import { withUnsaved } from "../src/entries/unsaved-entries";
import { dayKey, entryID } from "./test-utils";

function stored(id: string, sortKey: string): Entry {
  return {
    id: entryID(id),
    text: id,
    createdAt: "2026-09-01T10:00:00.000Z",
    date: dayKey("2026-09-01"),
    sortKey,
    parentId: null,
    pinned: false,
    collapsed: false,
    kind: "note",
    status: null,
  };
}

const filing = { date: dayKey("2026-09-01"), parentId: null, pinned: false } as const;
const atEnd = { ...filing, position: { kind: "end" } } as const;
const note = (text: string) => ({ kind: "note", text, status: null }) as const;

test("unsaved rows placed after a sibling come right behind it, in the order written", () => {
  // "a0V" shares a0's prefix, the case where a naive suffix would sort past it.
  const rows = withUnsaved(
    [stored("one", "a0"), stored("two", "a0V"), stored("three", "a1")],
    [
      {
        id: entryID("new-1"),
        content: note("new-1"),
        filing: { ...filing, position: { kind: "after", entryId: entryID("one") } },
      },
      {
        id: entryID("new-2"),
        content: note("new-2"),
        filing: { ...filing, position: { kind: "after", entryId: entryID("new-1") } },
      },
      { id: entryID("added"), content: note("added"), filing: atEnd },
    ],
  );

  expect(rows.map((row) => row.text)).toEqual(["one", "new-1", "new-2", "two", "three", "added"]);
});

test("an unsaved row placed first comes before every stored sibling", () => {
  const rows = withUnsaved(
    [stored("one", "a0"), stored("two", "a1")],
    [
      {
        id: entryID("first"),
        content: note("first"),
        filing: { ...filing, position: { kind: "start" } },
      },
    ],
  );

  expect(rows.map((row) => row.text)).toEqual(["first", "one", "two"]);
});

test("an unsaved row filed under a parent isn't pinned, though the list it was added in pins", () => {
  const [, child] = withUnsaved(
    [stored("parent", "a0")],
    [
      {
        id: entryID("child"),
        content: note("child"),
        filing: { ...atEnd, parentId: entryID("parent"), pinned: true },
      },
    ],
  );

  expect(child).toMatchObject({ parentId: "parent", pinned: false });
});

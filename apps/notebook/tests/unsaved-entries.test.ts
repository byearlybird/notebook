import { expect, test } from "vite-plus/test";
import type { Entry } from "../src/entries/entry-schema";
import {
  $unsavedMoves,
  confirmUnsaved,
  showMoveUntilSaved,
  withUnsaved,
} from "../src/entries/unsaved-entries";
import type { UnsavedMove } from "../src/entries/unsaved-entries";
import { dayKey, entryID } from "./testing";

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
        kind: "content",
        id: entryID("new-1"),
        content: note("new-1"),
        filing: { ...filing, position: { kind: "after", entryId: entryID("one") } },
      },
      {
        kind: "content",
        id: entryID("new-2"),
        content: note("new-2"),
        filing: { ...filing, position: { kind: "after", entryId: entryID("new-1") } },
      },
      { kind: "content", id: entryID("added"), content: note("added"), filing: atEnd },
    ],
  );

  expect(rows.map((row) => row.text)).toEqual(["one", "new-1", "new-2", "two", "three", "added"]);
});

test("an unsaved row placed first comes before every stored sibling", () => {
  const rows = withUnsaved(
    [stored("one", "a0"), stored("two", "a1")],
    [
      {
        kind: "content",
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
        kind: "content",
        id: entryID("child"),
        content: note("child"),
        filing: { ...atEnd, parentId: entryID("parent"), pinned: true },
      },
    ],
  );

  expect(child).toMatchObject({ parentId: "parent", pinned: false });
});

test("text typed into a stored row keeps the kind and status stored for it", () => {
  // The task was ticked elsewhere while its row was open here.
  const task: Entry = { ...stored("task", "a0"), kind: "task", status: "complete" };
  const [row] = withUnsaved([task], [{ kind: "text", id: entryID("task"), text: "typed" }]);

  expect(row).toMatchObject({ text: "typed", kind: "task", status: "complete" });
});

test("a row nested under the one above shows last among its children, which unfold", () => {
  const parent = { ...stored("parent", "a0"), collapsed: true };
  const child = { ...stored("child", "a0"), parentId: parent.id };
  const moved = { ...stored("moved", "a1"), pinned: true };

  const rows = withUnsaved(
    [parent, child, moved, stored("below", "a2")],
    [],
    [{ id: moved.id, parentId: parent.id, position: { kind: "end" } }],
  );

  const under = rows.filter((row) => row.parentId === parent.id);
  expect(under.map((row) => row.text)).toEqual(["child", "moved"]);
  expect(under[1]?.pinned).toBe(false);
  expect(rows.find((row) => row.id === parent.id)?.collapsed).toBe(false);
});

test("a row lifted out shows right after its old parent, before the parent's next sibling", () => {
  const parent = stored("parent", "a0");
  const lifted = { ...stored("lifted", "a0"), parentId: parent.id };

  const rows = withUnsaved(
    // "a0V" shares the parent's prefix, the case where a naive suffix would sort past it.
    [parent, lifted, stored("next", "a0V")],
    [],
    [{ id: lifted.id, parentId: null, position: { kind: "after", entryId: parent.id } }],
  );

  const roots = rows.filter((row) => row.parentId === null);
  expect(roots.map((row) => row.text)).toEqual(["parent", "lifted", "next"]);
});

test("a new row added after a row just nested shows behind it, not at its old place", () => {
  const parent = stored("parent", "a0");
  const nested = stored("nested", "a1");

  const rows = withUnsaved(
    [parent, nested, stored("below", "a2")],
    [
      {
        kind: "content",
        id: entryID("added"),
        content: note("added"),
        filing: {
          date: nested.date,
          parentId: parent.id,
          pinned: false,
          position: { kind: "after", entryId: nested.id },
        },
      },
    ],
    [{ id: nested.id, parentId: parent.id, position: { kind: "end" } }],
  );

  const under = rows.filter((row) => row.parentId === parent.id);
  expect(under.map((row) => row.text)).toEqual(["nested", "added"]);
});

function nestedUnder(parentId: string, id: string): UnsavedMove {
  return { id: entryID(id), parentId: entryID(parentId), position: { kind: "end" } };
}

test("a move whose write moved nothing stops showing at once", async () => {
  const move = nestedUnder("parent", "refused");
  const write = Promise.resolve(false);

  showMoveUntilSaved(move, write);
  expect($unsavedMoves.get()).toContain(move);
  await write;

  expect($unsavedMoves.get()).not.toContain(move);
});

test("a move shows until a read finds its row under the new parent", () => {
  const move = nestedUnder("parent", "pending");
  const row = stored("pending", "a1");
  showMoveUntilSaved(move, new Promise(() => {}));

  confirmUnsaved([row]);
  expect($unsavedMoves.get()).toContain(move);

  confirmUnsaved([{ ...row, parentId: move.parentId }]);
  expect($unsavedMoves.get()).not.toContain(move);
});

test("a committed move outlasts reads without its row, and no read with it", async () => {
  const move = nestedUnder("parent", "committed");
  const write = Promise.resolve(true);
  showMoveUntilSaved(move, write);
  await write;

  confirmUnsaved([stored("other", "a0")]);
  expect($unsavedMoves.get()).toContain(move);

  // Stored under another parent, as when another device moved it since.
  confirmUnsaved([stored("committed", "a1")]);
  expect($unsavedMoves.get()).not.toContain(move);
});

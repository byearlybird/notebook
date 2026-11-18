import { expect, test } from "vite-plus/test";
import {
  canCopy,
  canMoveToDay,
  canNest,
  neighbour,
  rowsBetween,
  visibleRows,
} from "../src/editor/visible-rows";
import type { EntryNode } from "../src/entries/entry-model";
import { dayKey, entryID } from "./testing";

function node(id: string, date: string, children: EntryNode[] = [], collapsed = false): EntryNode {
  return {
    id: entryID(id),
    text: id,
    createdAt: "2026-09-01T10:00:00.000Z",
    date: dayKey(date),
    sortKey: "a0",
    parentId: null,
    pinned: false,
    collapsed,
    kind: "note",
    status: null,
    children,
  };
}

const MONDAY = "2026-09-07";
const TUESDAY = "2026-09-08";
const rows = visibleRows([
  node("plan", MONDAY, [node("book", MONDAY, [node("seat", MONDAY)]), node("pack", MONDAY)]),
  node("folded", MONDAY, [node("hidden", MONDAY)], true),
  node("call", TUESDAY),
]);
const row = (id: string) => rows.find((candidate) => candidate.id === entryID(id))!;

test("rows read down the page: children after their parent, each day in turn, nothing folded away", () => {
  expect(rows.map((shown) => `${shown.depth}:${shown.id}`)).toEqual([
    "0:plan",
    "1:book",
    "2:seat",
    "1:pack",
    "0:folded",
    "0:call",
  ]);
});

test("a row's height counts what is folded under it, and a day's first row has none above it", () => {
  expect(row("plan")).toMatchObject({ treeHeight: 3, hasSiblingAbove: false });
  expect(row("folded")).toMatchObject({ treeHeight: 2, hasSiblingAbove: true });
  expect(row("pack")).toMatchObject({ treeHeight: 1, hasSiblingAbove: true });
  expect(row("call")).toMatchObject({ treeHeight: 1, hasSiblingAbove: false });
});

test("a row nests only under a row above it, and only if its deepest row still fits", () => {
  expect(canNest(row("pack"))).toBe(true);
  // First in its list.
  expect(canNest(row("book"))).toBe(false);
  // Already at the third level.
  expect(canNest({ depth: 2, treeHeight: 1, hasSiblingAbove: true })).toBe(false);
  // Its folded child would land on a fourth.
  expect(canNest({ ...row("folded"), depth: 1 })).toBe(false);
});

test("only a top-level row with something to keep it is filed on another day, and only a row with something in it copies", () => {
  expect(canMoveToDay(row("call"), "call")).toBe(true);
  // A child is filed with its root.
  expect(canMoveToDay(row("pack"), "pack")).toBe(false);
  // A blank row would be deleted as the picker commits it, unless rows under it keep it.
  expect(canMoveToDay(row("call"), "  ")).toBe(false);
  expect(canMoveToDay(row("folded"), "")).toBe(true);

  expect(canCopy(row("call"), "")).toBe(false);
  expect(canCopy(row("folded"), "")).toBe(true);
});

test("the row below is the next down the page, out of a nested list and into the next day if asked", () => {
  expect(neighbour(rows, entryID("seat"), 1, "day")?.id).toBe("pack");
  expect(neighbour(rows, entryID("folded"), 1, "page")?.id).toBe("call");
  expect(neighbour(rows, entryID("folded"), 1, "day")).toBeUndefined();
  expect(neighbour(rows, entryID("plan"), -1, "page")).toBeUndefined();
});

test("the rows between two are the same whichever is named first, and none if one is off the page", () => {
  const ids = (one: string, other: string) =>
    rowsBetween(rows, entryID(one), entryID(other)).map((shown) => shown.id);

  expect(ids("pack", "book")).toEqual(["book", "seat", "pack"]);
  expect(ids("book", "pack")).toEqual(["book", "seat", "pack"]);
  expect(ids("book", "gone")).toEqual([]);
});

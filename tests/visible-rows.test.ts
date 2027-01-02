import { expect, test } from "bun:test";
import { canNest, visibleRows } from "../src/libs/entries/visible-rows";
import type { EntryNode } from "../src/libs/entries/entry-model";
import { dayKey, placement } from "./testing";

function node(id: string, date: string, children: EntryNode[] = [], collapsed = false): EntryNode {
  return {
    ...placement({ id, date: dayKey(date), collapsed }),
    text: id,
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
const row = (id: string) => rows.find((candidate) => candidate.id === id)!;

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

test("a row nests only under a row above it on its day, and only if its deepest row, folded or not, still fits", () => {
  expect(canNest(row("pack"))).toBe(true);
  expect(canNest(row("folded"))).toBe(true);
  expect(canNest(row("plan"))).toBe(false);
  expect(canNest(row("call"))).toBe(false);
  expect(canNest(row("book"))).toBe(false);
  expect(canNest({ depth: 2, treeHeight: 1, hasSiblingAbove: true })).toBe(false);
  expect(canNest({ ...row("folded"), depth: 1 })).toBe(false);
});

import { expect, test } from "vite-plus/test";
import { copiedRows, copiedText } from "../src/editor/entry-copy";
import { planPaste } from "../src/editor/entry-paste";
import type { EntryNode } from "../src/entries/entry-model";
import type { TaskStatus } from "../src/entries/entry-schema";
import { dayKey, entryID } from "./testing";

const note = (text: string) => ({ kind: "note", text, status: null }) as const;
const leaf = (text: string) => ({ ...note(text), children: [] });

function node(id: string, text: string, children: EntryNode[] = [], collapsed = false): EntryNode {
  return {
    id: entryID(id),
    createdAt: "2026-09-01T10:00:00.000Z",
    date: dayKey("2026-09-01"),
    sortKey: "a0",
    parentId: null,
    pinned: false,
    collapsed,
    ...note(text),
    children,
  };
}

function taskNode(id: string, text: string, status: TaskStatus): EntryNode {
  return { ...node(id, text), kind: "task", status };
}

test("an entry without children copies as its text alone", () => {
  expect(copiedText(note("Buy milk\nand eggs"), [])).toBe("Buy milk\nand eggs");
});

test("an entry with children copies as a nested Markdown list", () => {
  const children = [{ ...note("Book flights"), children: [leaf("Window seat")] }, leaf("Pack")];

  expect(copiedText(note("Plan the trip"), children)).toBe(
    ["- Plan the trip", "  - Book flights", "    - Window seat", "  - Pack"].join("\n"),
  );
});

test("a multi-line entry in a list stays one item", () => {
  expect(copiedText(note("Trip\nin May"), [leaf("Hotel\nnear the beach")])).toBe(
    ["- Trip", "  in May", "  - Hotel", "    near the beach"].join("\n"),
  );
});

test("a task in a list copies with its checkbox, by status", () => {
  const children = [
    { kind: "task", text: "Book", status: "complete", children: [] },
    { kind: "task", text: "Rent a car", status: "cancelled", children: [] },
  ] as const;

  expect(copiedText({ kind: "task", text: "Trip", status: "incomplete" }, children)).toBe(
    ["- [ ] Trip", "  - [x] Book", "  - [-] Rent a car"].join("\n"),
  );
});

test("selected rows copy as a list in reading order, indented from the shallowest of them", () => {
  const tree = [
    node("trip", "Trip", [node("book", "Book", [node("seat", "Seat")]), node("pack", "Pack")]),
    taskNode("call", "Call", "complete"),
  ];
  const selected = new Set([entryID("book"), entryID("seat"), entryID("call")]);

  expect(copiedRows(tree, selected)).toBe(["  - Book", "    - Seat", "- [x] Call"].join("\n"));
});

test("one selected row copies as its text, and a folded one brings the rows folded under it", () => {
  const tree = [node("trip", "Trip", [node("book", "Book")], true), node("pack", "Pack")];

  expect(copiedRows(tree, new Set([entryID("pack")]))).toBe("Pack");
  expect(copiedRows(tree, new Set([entryID("trip")]))).toBe("- Trip\n  - Book");
});

test("a copied tree pastes back with the nesting and checkboxes it had", () => {
  const children = [
    { kind: "task", text: "Book", status: "complete", children: [leaf("Window seat")] },
    leaf("Pack"),
  ] as const;
  const copied = copiedText({ kind: "task", text: "Trip", status: "incomplete" }, children);

  expect(planPaste({ text: "", start: 0, end: 0 }, copied, 2)).toMatchObject({
    keepText: "Trip",
    keepTask: "incomplete",
    rows: [
      { text: "Book", task: "complete", depth: 1 },
      { text: "Window seat", task: null, depth: 2 },
      { text: "Pack", task: null, depth: 1 },
    ],
  });
});

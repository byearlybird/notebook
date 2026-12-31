import { expect, test } from "bun:test";
import { copiedRows, copiedText } from "../src/libs/entries/entry-copy";
import { planPaste } from "../src/libs/entries/entry-paste";
import { richText } from "../src/libs/entries/rich-text";
import type { EntryNode } from "../src/libs/entries/entry-model";
import type { TaskStatus } from "../src/libs/entries/entry-schema";
import { placement } from "./testing";

function node(id: string, text: string, children: EntryNode[] = [], collapsed = false): EntryNode {
  return {
    ...placement({ id, collapsed }),
    kind: "note",
    text,
    status: null,
    children,
  };
}

function taskNode(
  id: string,
  text: string,
  status: TaskStatus,
  children: EntryNode[] = [],
): EntryNode {
  return { ...node(id, text, children), kind: "task", status };
}

test("a tree copies as a nested Markdown list, and pastes back as it was", () => {
  const trip = taskNode("trip", "Trip\nin May", "incomplete", [
    taskNode("book", "Book", "complete", [node("seat", "Window seat")]),
    node("hotel", "Hotel\nnear the beach"),
  ]);
  const copied = copiedRows([trip], new Set(["trip", "book", "seat", "hotel"]));
  expect(copiedText(trip, trip.children)).toBe(copied);

  expect(copied).toBe(
    [
      "- [ ] Trip",
      "  in May",
      "  - [x] Book",
      "    - Window seat",
      "  - Hotel",
      "    near the beach",
    ].join("\n"),
  );
  expect(planPaste({ text: "", start: 0, end: 0 }, copied, 2)).toEqual({
    kind: "split",
    keep: { text: "Trip\nin May", task: "incomplete" },
    rows: [
      { text: "Book", task: "complete", depth: 1 },
      { text: "Window seat", task: null, depth: 2 },
      { text: "Hotel\nnear the beach", task: null, depth: 1 },
    ],
    caretOffset: 20,
  });
});

test("formatted rows copy as Markdown, line by line, and paste back formatted", () => {
  const text = richText([
    { text: "Trip", bold: true },
    { text: " in\nMay, ", bold: true },
    { text: "or June" },
  ]);
  const trip = { ...taskNode("trip", "", "incomplete"), ...text };
  const copied = copiedRows([trip, node("pack", "Pack")], new Set(["trip", "pack"]));

  expect(copied).toBe("- [ ] **Trip in**\n  **May,** or June\n- Pack");
  expect(planPaste({ text: "", start: 0, end: 0 }, copied, 2)).toMatchObject({
    keep: {
      task: "incomplete",
      ...richText([
        { text: "Trip in", bold: true },
        { text: "\n" },
        { text: "May,", bold: true },
        { text: " or June" },
      ]),
    },
  });
  expect(copiedText(trip, [])).toBe("**Trip in**\n**May,** or June");
});

test("selected rows copy as a list in reading order, indented from the shallowest of them", () => {
  const tree = [
    node("trip", "Trip", [node("book", "Book", [node("seat", "Seat")]), node("pack", "Pack")]),
    taskNode("call", "Call", "complete"),
  ];
  const selected = new Set(["book", "seat", "call"]);

  expect(copiedRows(tree, selected)).toBe(["  - Book", "    - Seat", "- [x] Call"].join("\n"));
});

test("one selected row copies as its text", () => {
  expect(copiedRows([node("milk", "Buy milk\nand eggs")], new Set(["milk"]))).toBe(
    "Buy milk\nand eggs",
  );
});

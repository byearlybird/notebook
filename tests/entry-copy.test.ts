import { expect, test } from "bun:test";
import { copiedRows, copiedText } from "../src/libs/entries/entry-copy";
import { planPaste } from "../src/libs/entries/entry-paste";
import type { EntryNode } from "../src/libs/entries/entry-model";
import type { TaskStatus } from "../src/libs/entries/entry-schema";
import { placement } from "./testing";

const note = (text: string) => ({ kind: "note", text, status: null }) as const;
const leaf = (text: string) => ({ ...note(text), children: [] });

function node(id: string, text: string, children: EntryNode[] = [], collapsed = false): EntryNode {
  return {
    ...placement({ id, collapsed }),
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

test("a tree copies as a nested Markdown list, and pastes back as it was", () => {
  const children = [
    { kind: "task", text: "Book", status: "complete", children: [leaf("Window seat")] },
    leaf("Hotel\nnear the beach"),
  ] as const;
  const copied = copiedText({ kind: "task", text: "Trip\nin May", status: "incomplete" }, children);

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
    keepText: "Trip\nin May",
    keepTask: "incomplete",
    rows: [
      { text: "Book", task: "complete", depth: 1 },
      { text: "Window seat", task: null, depth: 2 },
      { text: "Hotel\nnear the beach", task: null, depth: 1 },
    ],
    caretOffset: 20,
  });
});

test("selected rows copy as a list in reading order, indented from the shallowest of them", () => {
  const tree = [
    node("trip", "Trip", [node("book", "Book", [node("seat", "Seat")]), node("pack", "Pack")]),
    taskNode("call", "Call", "complete"),
  ];
  const selected = new Set(["book", "seat", "call"]);

  expect(copiedRows(tree, selected)).toBe(["  - Book", "    - Seat", "- [x] Call"].join("\n"));
});

test("one selected row copies as its text, and a folded one brings the rows folded under it", () => {
  const tree = [node("trip", "Trip", [node("book", "Book")], true), node("pack", "Pack")];

  expect(copiedRows(tree, new Set(["pack"]))).toBe("Pack");
  expect(copiedRows(tree, new Set(["trip"]))).toBe("- Trip\n  - Book");
});

import { expect, test } from "vite-plus/test";
import { planPaste } from "../src/editor/entry-paste";

/** A row's text with its caret written in as `|`. */
function row(marked: string) {
  const at = marked.indexOf("|");
  return { text: marked.replace("|", ""), start: at, end: at };
}

/** A pasted line that is no task and nests under nothing. */
const flat = (text: string) => ({ text, task: null, depth: 0 });

/** Room for two levels under the row, as a day's top level has. */
const ROOM = 2;

test("a paste without a line break is left to the textarea", () => {
  expect(planPaste(row("buy |"), "milk", ROOM)).toEqual({ kind: "native" });
});

test("a single line with a break is pasted at the caret as it is, without the break", () => {
  expect(planPaste(row("buy| today"), " - milk\n", ROOM)).toEqual({
    kind: "insert",
    text: "buy - milk today",
    caretOffset: 10,
  });
});

test("several lines split the row, the text after the caret moving to the last", () => {
  expect(planPaste(row("buy | today"), "milk\neggs\nbread", ROOM)).toEqual({
    kind: "split",
    keepText: "buy milk",
    keepTask: null,
    rows: [flat("eggs"), flat("bread today")],
    caretOffset: 5,
  });
});

test("pasted lines are trimmed, lose a leading bullet, and blank ones are skipped", () => {
  expect(planPaste(row("|"), "- milk\r\n\n  * eggs  \n• bread\n", ROOM)).toMatchObject({
    kind: "split",
    keepText: "milk",
    rows: [{ text: "eggs" }, { text: "bread" }],
    caretOffset: 5,
  });
});

test("a paste over a selection replaces it", () => {
  const selection = { ...row("buy |cheese today"), end: 10 };
  expect(planPaste(selection, "milk\neggs", ROOM)).toEqual({
    kind: "split",
    keepText: "buy milk",
    keepTask: null,
    rows: [flat("eggs today")],
    caretOffset: 4,
  });
});

test("a paste of only blank lines is left to the textarea", () => {
  expect(planPaste(row("buy |"), "\n\n", ROOM)).toEqual({ kind: "native" });
});

test("a Markdown list keeps its nesting and its checkboxes, as a copied tree is written", () => {
  const copied = [
    "- [ ] Plan the trip",
    "  - [x] Book flights",
    "    - Window seat",
    "  - [-] Rent a car",
    "- Pack",
  ].join("\n");

  expect(planPaste(row("|"), copied, ROOM)).toEqual({
    kind: "split",
    keepText: "Plan the trip",
    // The row had no text of its own, so it takes the first line's checkbox.
    keepTask: "incomplete",
    rows: [
      { text: "Book flights", task: "complete", depth: 1 },
      { text: "Window seat", task: null, depth: 2 },
      { text: "Rent a car", task: "cancelled", depth: 1 },
      { text: "Pack", task: null, depth: 0 },
    ],
    caretOffset: 4,
  });
});

test("a row with text of its own keeps its kind when a checkbox is pasted into it", () => {
  expect(planPaste(row("call |"), "- [x] mom\n- dad", ROOM)).toMatchObject({
    keepText: "call mom",
    keepTask: null,
  });
});

test("a list nests no deeper than the room under the row, the rest staying at the last level", () => {
  const deep = "- a\n  - b\n    - c\n      - d";
  const depths = (room: number) => {
    const plan = planPaste(row("|"), deep, room);
    return plan.kind === "split" ? plan.rows.map((pasted) => pasted.depth) : null;
  };

  expect(depths(2)).toEqual([1, 2, 2]);
  expect(depths(0)).toEqual([0, 0, 0]);
});

test("an unmarked line indented under a list item continues it, as a multi-line entry is copied", () => {
  expect(planPaste(row("|"), "- Trip\n  in May\n  - Hotel\n    near the beach", ROOM)).toEqual({
    kind: "split",
    keepText: "Trip\nin May",
    keepTask: null,
    rows: [{ text: "Hotel\nnear the beach", task: null, depth: 1 }],
    caretOffset: 20,
  });
});

test("indented lines that aren't list items stay flat, since indented prose is no outline", () => {
  expect(planPaste(row("|"), "one\n    two\n        three", ROOM)).toMatchObject({
    rows: [flat("two"), flat("three")],
  });
});

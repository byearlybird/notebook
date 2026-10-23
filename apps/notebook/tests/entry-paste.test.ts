import { expect, test } from "vite-plus/test";
import { planPaste } from "../src/editor/entry-paste.ts";

/** A row's text with its caret written in as `|`. */
function row(marked: string) {
  const at = marked.indexOf("|");
  return { text: marked.replace("|", ""), start: at, end: at };
}

test("a paste without a line break is left to the textarea", () => {
  expect(planPaste(row("buy |"), "milk")).toEqual({ kind: "native" });
});

test("a single line with a break is pasted at the caret as it is, without the break", () => {
  expect(planPaste(row("buy| today"), " - milk\n")).toEqual({
    kind: "insert",
    text: "buy - milk today",
    caretOffset: 10,
  });
});

test("several lines split the row, the text after the caret moving to the last", () => {
  expect(planPaste(row("buy | today"), "milk\neggs\nbread")).toEqual({
    kind: "split",
    keepText: "buy milk",
    partTexts: ["eggs", "bread today"],
    caretOffset: 5,
  });
});

test("pasted lines are trimmed, lose a leading bullet, and blank ones are skipped", () => {
  expect(planPaste(row("|"), "- milk\r\n\n  * eggs  \n• bread\n")).toEqual({
    kind: "split",
    keepText: "milk",
    partTexts: ["eggs", "bread"],
    caretOffset: 5,
  });
});

test("a paste over a selection replaces it", () => {
  const selection = { ...row("buy |cheese today"), end: 10 };
  expect(planPaste(selection, "milk\neggs")).toEqual({
    kind: "split",
    keepText: "buy milk",
    partTexts: ["eggs today"],
    caretOffset: 4,
  });
});

test("a paste of only blank lines is left to the textarea", () => {
  expect(planPaste(row("buy |"), "\n\n")).toEqual({ kind: "native" });
});

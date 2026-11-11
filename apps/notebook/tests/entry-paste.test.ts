import { expect, test } from "vite-plus/test";
import { pastedLines } from "../src/editor/entry-paste";

test("a single line pastes as it is, without a trailing line break", () => {
  expect(pastedLines("  - milk\n")).toEqual(["  - milk"]);
});

test("several lines paste as rows, trimmed, without bullets or blank lines", () => {
  expect(pastedLines("- milk\r\n\n  * eggs  \n• bread\nplain")).toEqual([
    "milk",
    "eggs",
    "bread",
    "plain",
  ]);
});

test("blank text pastes nothing", () => {
  expect(pastedLines(" \n\n")).toEqual([]);
});

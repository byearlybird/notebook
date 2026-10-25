import { expect, test } from "vite-plus/test";
import { kindsFor, LONG_TEXT_CHARS } from "../src/extract";

test("kindsFor asks for key points only once a text is long", () => {
  expect(kindsFor("x".repeat(LONG_TEXT_CHARS))).toEqual(["task", "mood"]);
  expect(kindsFor("x".repeat(LONG_TEXT_CHARS + 1))).toEqual(["note", "task", "mood"]);
});

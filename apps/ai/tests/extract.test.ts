import { expect, test } from "vite-plus/test";
import { kindsFor, LONG_TEXT_CHARS, MAX_TEXT_CHARS, parseExtractRequest } from "../src/extract.ts";

test("parseExtractRequest trims the text", () => {
  expect(parseExtractRequest({ text: "  call the dentist \n" })).toEqual({
    ok: true,
    value: "call the dentist",
  });
});

test("parseExtractRequest refuses a body without text, blank text, and text over the cap", () => {
  expect(parseExtractRequest(null).ok).toBe(false);
  expect(parseExtractRequest({}).ok).toBe(false);
  expect(parseExtractRequest({ text: 42 }).ok).toBe(false);
  expect(parseExtractRequest({ text: "   " }).ok).toBe(false);
  expect(parseExtractRequest({ text: "x".repeat(MAX_TEXT_CHARS) }).ok).toBe(true);
  expect(parseExtractRequest({ text: "x".repeat(MAX_TEXT_CHARS + 1) }).ok).toBe(false);
});

test("kindsFor asks for key points only once a text is long", () => {
  expect(kindsFor("x".repeat(LONG_TEXT_CHARS))).toEqual(["task", "mood"]);
  expect(kindsFor("x".repeat(LONG_TEXT_CHARS + 1))).toEqual(["note", "task", "mood"]);
});

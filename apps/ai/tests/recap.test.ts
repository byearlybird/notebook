import { expect, test } from "vite-plus/test";
import { MAX_RECAP_CHARS, parseRecapRequest } from "../src/recap.ts";

test("parseRecapRequest trims the outline", () => {
  expect(parseRecapRequest({ text: "\n## Sunday\n- walk \n" })).toEqual({
    ok: true,
    value: "## Sunday\n- walk",
  });
});

test("parseRecapRequest refuses a body without text, blank text, and text over the cap", () => {
  expect(parseRecapRequest(null).ok).toBe(false);
  expect(parseRecapRequest({ text: 42 }).ok).toBe(false);
  expect(parseRecapRequest({ text: "  " }).ok).toBe(false);
  expect(parseRecapRequest({ text: "x".repeat(MAX_RECAP_CHARS) }).ok).toBe(true);
  expect(parseRecapRequest({ text: "x".repeat(MAX_RECAP_CHARS + 1) }).ok).toBe(false);
});

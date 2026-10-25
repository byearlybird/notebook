import { expect, test } from "vite-plus/test";
import { parseTextRequest } from "../src/text-request";

test("parseTextRequest trims the text", () => {
  expect(parseTextRequest({ text: "\n## Sunday\n- walk \n" }, 100)).toEqual({
    ok: true,
    value: "## Sunday\n- walk",
  });
});

test("parseTextRequest refuses a body without text, blank text, and text over the cap", () => {
  expect(parseTextRequest(null, 10).ok).toBe(false);
  expect(parseTextRequest({}, 10).ok).toBe(false);
  expect(parseTextRequest({ text: 42 }, 10).ok).toBe(false);
  expect(parseTextRequest({ text: "   " }, 10).ok).toBe(false);
  expect(parseTextRequest({ text: "x".repeat(10) }, 10).ok).toBe(true);
  expect(parseTextRequest({ text: "x".repeat(11) }, 10).ok).toBe(false);
});

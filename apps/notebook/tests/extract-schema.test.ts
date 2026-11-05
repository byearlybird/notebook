import { expect, test } from "vite-plus/test";
import { parseExtractResponse } from "../src/extract/extract-schema";

test("parseExtractResponse reads the key points and tasks", () => {
  const entries = [
    { kind: "note", text: "Moving to the new office in spring" },
    { kind: "task", text: "Walk the dog" },
  ];
  expect(parseExtractResponse({ entries })).toEqual({ ok: true, value: entries });
  expect(parseExtractResponse({ entries: [] })).toEqual({ ok: true, value: [] });
});

test("parseExtractResponse refuses a reply the model strayed from, whole", () => {
  for (const reply of [
    null,
    {},
    { entries: "none" },
    {
      entries: [
        { kind: "task", text: "Buy milk" },
        { kind: "idea", text: "Nice day" },
      ],
    },
    { entries: [{ kind: "task" }] },
    { entries: [{ kind: "task", text: 3 }] },
  ]) {
    expect(parseExtractResponse(reply).ok).toBe(false);
  }
});

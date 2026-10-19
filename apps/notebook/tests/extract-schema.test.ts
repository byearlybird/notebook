import { expect, test } from "vite-plus/test";
import { parseExtractResponse } from "../src/extract/extract-schema.ts";

test("parseExtractResponse reads the tasks and moods", () => {
  const entries = [
    { kind: "task", text: "Walk the dog" },
    { kind: "mood", text: "Frustrated" },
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
        { kind: "note", text: "Nice day" },
      ],
    },
    { entries: [{ kind: "task" }] },
    { entries: [{ kind: "mood", text: 3 }] },
  ]) {
    expect(parseExtractResponse(reply).ok).toBe(false);
  }
});

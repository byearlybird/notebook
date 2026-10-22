import { expect, test } from "vite-plus/test";
import { parseExtractResponse } from "../src/extract/extract-schema.ts";

test("parseExtractResponse reads the key points, tasks and moods", () => {
  const entries = [
    { kind: "note", text: "Moving to the new office in spring" },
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
        { kind: "idea", text: "Nice day" },
      ],
    },
    { entries: [{ kind: "task" }] },
    { entries: [{ kind: "mood", text: 3 }] },
  ]) {
    expect(parseExtractResponse(reply).ok).toBe(false);
  }
});

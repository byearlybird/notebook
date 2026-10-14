import { expect, test } from "vite-plus/test";
import { toggleStatus, withContent } from "../src/entries/entry-model.ts";
import type { Entry } from "../src/entries/entry-schema.ts";

const task: Entry = {
  id: "11111111-1111-4111-8111-111111111111",
  text: "buy milk",
  createdAt: "2026-09-01T10:00:00.000Z",
  date: "2026-09-01",
  period: "day",
  sortKey: "a0",
  parentId: null,
  type: "task",
  status: "incomplete",
};

test("withContent drops keys that are not part of an entry", () => {
  const node = { ...task, children: [{ ...task, id: "child" }] };

  expect(Object.keys(withContent(node, toggleStatus(node))).sort()).toEqual([
    "createdAt",
    "date",
    "id",
    "parentId",
    "period",
    "sortKey",
    "status",
    "text",
    "type",
  ]);
});

test("switching a task to a note clears its status", () => {
  const note = withContent(task, { type: "note", text: task.text, status: null });

  expect(note.type).toBe("note");
  expect(note.status).toBe(null);
});

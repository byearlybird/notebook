import { expect, test } from "vite-plus/test";
import { toggleStatus, withContent, withKind } from "../src/entries/entry-model.ts";
import type { Entry } from "../src/entries/entry-schema.ts";
import { entryID } from "./test-utils.ts";

const task: Entry = {
  id: entryID("11111111-1111-4111-8111-111111111111"),
  text: "buy milk",
  createdAt: "2026-09-01T10:00:00.000Z",
  date: "2026-09-01",
  period: "day",
  sortKey: "a0",
  parentId: null,
  collapsed: false,
  kind: "task",
  status: "incomplete",
};

test("withContent drops keys that are not part of an entry", () => {
  const node = { ...task, children: [{ ...task, id: entryID("child") }] };

  expect(Object.keys(withContent(node, toggleStatus(node))).sort()).toEqual([
    "collapsed",
    "createdAt",
    "date",
    "id",
    "kind",
    "parentId",
    "period",
    "sortKey",
    "status",
    "text",
  ]);
});

test("switching a task to a note clears its status", () => {
  const note = withContent(task, { kind: "note", text: task.text, status: null });

  expect(note.kind).toBe("note");
  expect(note.status).toBe(null);
});

test("switching a task to a mood keeps it a mood with no status", () => {
  const mood = withContent(task, withKind(task, "mood"));

  expect(mood.kind).toBe("mood");
  expect(mood.status).toBe(null);
});

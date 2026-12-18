import { expect, test } from "vite-plus/test";
import { toggleStatus, withContent } from "../src/entries/entry-model";
import type { Entry } from "../src/entries/entry-schema";
import { dayKey, entryID } from "./testing";

const task: Entry = {
  id: entryID("11111111-1111-4111-8111-111111111111"),
  text: "buy milk",
  createdAt: "2026-09-01T10:00:00.000Z",
  date: dayKey("2026-09-01"),
  sortKey: "a0",
  parentId: null,
  pinned: false,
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
    "pinned",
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

test("the checkbox completes an open task and reopens a completed one", () => {
  expect(toggleStatus(task).status).toBe("complete");
  expect(toggleStatus(toggleStatus(task)).status).toBe("incomplete");
});

import { expect, test } from "vite-plus/test";
import { toggleStatus, toggleTaskStatus, withContent, withKind } from "../src/entries/entry-model";
import type { Content } from "../src/entries/entry-model";
import type { Entry } from "../src/entries/entry-schema";
import { dayKey, entryID } from "../src/testing";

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

test("switching a task to a mood keeps it a mood with no status", () => {
  const mood = withContent(task, withKind(task, "mood"));

  expect(mood.kind).toBe("mood");
  expect(mood.status).toBe(null);
});

const cancel = (content: Content) => toggleTaskStatus(content, "cancelled");
const complete = (content: Content) => toggleTaskStatus(content, "complete");

test("the checkbox completes an open task and reopens a completed or cancelled one", () => {
  expect(toggleStatus(task).status).toBe("complete");
  expect(toggleStatus(complete(task)).status).toBe("incomplete");
  expect(toggleStatus(cancel(task)).status).toBe("incomplete");
});

test("complete and cancel each set their status from any other, and reopen from their own", () => {
  expect(cancel(complete(task)).status).toBe("cancelled");
  expect(complete(cancel(task)).status).toBe("complete");
  expect(cancel(cancel(task)).status).toBe("incomplete");
  expect(complete(complete(task)).status).toBe("incomplete");
});

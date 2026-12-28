import { expect, test } from "bun:test";
import { toggleStatus, withContent } from "../src/libs/entries/entry-model";
import type { Entry } from "../src/libs/entries/entry-schema";
import { placement } from "./testing";

const task: Entry = {
  ...placement(),
  text: "buy milk",
  kind: "task",
  status: "incomplete",
};

test("withContent drops keys that are not part of an entry", () => {
  const node = { ...task, children: [{ ...task, id: "child" }] };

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

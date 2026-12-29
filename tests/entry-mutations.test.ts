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

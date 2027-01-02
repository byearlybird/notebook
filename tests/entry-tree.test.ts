import { expect, test } from "bun:test";
import {
  keepUnchangedDays,
  nestEntries,
  topLevelEntries,
  withContent,
} from "../src/libs/entries/entry-model";
import type { EntryNode } from "../src/libs/entries/entry-model";
import type { Entry } from "../src/libs/entries/entry-schema";
import { dayKey, placement } from "./testing";

function entry(id: string, parentId: string | null, date = dayKey("2026-09-01")): Entry {
  return {
    ...placement({ id, parentId, date }),
    text: id,
    kind: "note",
    status: null,
  };
}

function shape(nodes: EntryNode[]): unknown[] {
  return nodes.map((node) =>
    node.children.length ? { [node.id]: shape(node.children) } : node.id,
  );
}

function tree(entries: Entry[]): unknown[] {
  return shape(nestEntries(entries, topLevelEntries(entries)));
}

test("a tree nests under its root", () => {
  const entries = [entry("root", null), entry("child", "root"), entry("grandchild", "child")];

  expect(topLevelEntries(entries).map((row) => row.id)).toEqual(["root"]);
  expect(tree(entries)).toEqual([{ root: [{ child: ["grandchild"] }] }]);
});

test("a child whose parent was deleted elsewhere shows at the top level", () => {
  const entries = [
    entry("root", null),
    entry("orphan", "deleted"),
    entry("under-orphan", "orphan"),
  ];

  expect(tree(entries)).toEqual(["root", { orphan: ["under-orphan"] }]);
});

test("two entries indented under each other on two devices both still show", () => {
  const entries = [entry("a", "b"), entry("b", "a")];

  expect(tree(entries)).toEqual([{ a: ["b"] }]);
});

test("a child left on its root's old date shows at the top level of that date", () => {
  // The root moved to another day on one device while the child was added on another.
  const entries = [entry("child", "moved-root", dayKey("2026-09-01"))];

  expect(tree(entries)).toEqual(["child"]);
});

test("a child under a root the view doesn't show stays hidden", () => {
  const shown = entry("shown", null);
  const entries = [shown, entry("done", null), entry("child", "done")];

  expect(shape(nestEntries(entries, [shown]))).toEqual(["shown"]);
});

test("an entry made from a row on the page leaves the rows under it behind", () => {
  const root = entry("root", null);
  const [node] = nestEntries([root, entry("child", "root")], [root]);

  expect(withContent(node!, { kind: "note", text: "edited", status: null })).toEqual({
    ...root,
    text: "edited",
  });
});

test("a read keeps the day objects it didn't change, and replaces the ones it did", () => {
  const monday = dayKey("2026-09-01");
  const tuesday = dayKey("2026-09-02");
  const dayOf = (key: typeof monday, entries: Entry[]) => ({
    key,
    date: new Date(`${key}T00:00:00`),
    entries: nestEntries(entries, topLevelEntries(entries)),
  });
  const before = [
    dayOf(monday, [entry("milk", null), entry("oat", "milk")]),
    dayOf(tuesday, [entry("eggs", null, tuesday)]),
  ];

  const after = keepUnchangedDays(before, [
    dayOf(monday, [entry("milk", null), { ...entry("oat", "milk"), text: "oat milk" }]),
    dayOf(tuesday, [entry("eggs", null, tuesday)]),
    dayOf(dayKey("2026-09-03"), []),
  ]);

  expect(after[0]).not.toBe(before[0]);
  expect(after[0]?.entries[0]?.children[0]?.text).toBe("oat milk");
  expect(after[1]).toBe(before[1]);
  expect(after).toHaveLength(3);
});

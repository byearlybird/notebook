import { expect, test } from "vite-plus/test";
import {
  defineIndexes,
  encodeIndexValue,
  indexChanges,
  planIndexScan,
  planOrderedScan,
} from "./indexes";
import { parseWhere } from "./query";
import type { QueryScalar, Upgrade, Where } from "./query";
import { compareBytes, encodeKey } from "./storage";

const asStored: Upgrade = (stored) => stored;
const indexes = (declarations: unknown) =>
  defineIndexes(
    declarations,
    () => asStored,
    () => undefined,
  );
type Note = { title: string; done: boolean; listID: string; score: number };
const plan = (declarations: unknown, where: Where<Note> | Where<Note>[]) =>
  planIndexScan(indexes(declarations), "notes", parseWhere(where));

test("encoded index values sort by type, then by value, as stored keys", () => {
  // Strings sort by UTF-16 code unit, as JavaScript compares them.
  const ordered: QueryScalar[] = [
    null,
    false,
    true,
    -1e300,
    -2.5,
    -1,
    -Number.MIN_VALUE,
    0,
    Number.MIN_VALUE,
    1,
    2.5,
    1e300,
    "",
    "\u0000",
    "a",
    "ab",
    "b",
    "é",
  ];
  const sorted = [...ordered]
    .reverse()
    .sort((left, right) =>
      compareBytes(encodeKey([encodeIndexValue(left)]), encodeKey([encodeIndexValue(right)])),
    );
  expect(sorted).toEqual(ordered);
  expect(encodeIndexValue(-0)).toBe(encodeIndexValue(0));
  expect(new Set([1, "1", true, null].map((value) => encodeIndexValue(value))).size).toBe(4);
});

test("declarations need a list of fields or compound field lists per collection", () => {
  expect(indexes({}).version).toBeUndefined();
  expect(indexes({ notes: [] }).version).toBeUndefined();
  expect(indexes({ notes: ["done", "done", ["done"]] }).byCollection.get("notes")).toHaveLength(1);
  for (const invalid of [
    null,
    [],
    "done",
    { notes: "done" },
    { notes: [1] },
    { notes: [[]] },
    { notes: [["a", "a"]] },
    { notes: [["a", 1]] },
  ]) {
    expect(() => indexes(invalid)).toThrow("Indexes must be lists of fields keyed by collection");
  }
});

test("the version changes with the definitions and with how indexed records are read", () => {
  const base = indexes({ notes: ["done"] }).version;
  expect(indexes({ notes: ["done"] }).version).toBe(base);
  expect(indexes({ notes: [["done", "title"]] }).version).not.toBe(base);
  expect(
    defineIndexes(
      { notes: ["done"] },
      () => asStored,
      () => "upgrade v2",
    ).version,
  ).not.toBe(base);
  // How collections without indexes are read does not matter.
  expect(
    defineIndexes(
      { notes: ["done"] },
      () => asStored,
      (name) => (name === "tasks" ? "upgrade v2" : undefined),
    ).version,
  ).toBe(base);
});

test("a query uses the index whose every field has an equality condition, preferring the most fields", () => {
  const declared = { notes: ["done", ["listID", "done"], "score"] };
  expect(plan(declared, { done: true })).toEqual([
    "index",
    "notes",
    '["done"]',
    encodeIndexValue(true),
  ]);
  expect(plan(declared, { title: "x", done: false, listID: "l" })).toEqual([
    "index",
    "notes",
    '["listID","done"]',
    encodeIndexValue("l"),
    encodeIndexValue(false),
  ]);
  expect(plan(declared, { listID: "l" })).toBeUndefined();
  expect(plan(declared, [{ done: true }, { score: 1 }])).toBeUndefined();
  expect(plan(declared, { done: { ne: true }, score: { gt: 1 } })).toBeUndefined();
  expect(planIndexScan(indexes(declared), "notes", undefined)).toBeUndefined();
  expect(plan({ tasks: ["done"] }, { done: true })).toBeUndefined();
});

test("a sorted query walks a sort index only when no equality index matches more of its conditions", () => {
  // Regression: with "listID" and "score" indexed separately, a sorted query on one list
  // walked the whole collection in score order, looking up each record to find the list's.
  const ordered = (declarations: unknown, where: Where<Note> | undefined) =>
    planOrderedScan(
      indexes(declarations),
      "notes",
      where === undefined ? undefined : parseWhere(where),
      "score",
    )?.prefix;
  const separate = { notes: ["listID", "score"] };
  expect(ordered(separate, { listID: "l" })).toBeUndefined();
  expect(ordered(separate, undefined)).toEqual(["index", "notes", '["score"]']);
  expect(ordered(separate, { title: "x" })).toEqual(["index", "notes", '["score"]']);
  const compound = { notes: ["listID", ["listID", "score"], "score"] };
  expect(ordered(compound, { listID: "l" })).toEqual([
    "index",
    "notes",
    '["listID","score"]',
    encodeIndexValue("l"),
  ]);
  // An equality condition on the sort field bounds the range, matching the compound index.
  expect(ordered({ notes: [["listID", "score"]] }, { listID: "l", score: 1 })).toEqual([
    "index",
    "notes",
    '["listID","score"]',
    encodeIndexValue("l"),
  ]);
});

test("index entries cover records whose indexed fields all hold single values, from the upgraded record", () => {
  const set = defineIndexes(
    { notes: ["done", ["listID", "done"]] },
    () => (stored) => ({ ...stored, done: stored.done ?? false }),
    () => undefined,
  );
  const keys = (value: Record<string, unknown> | null | undefined) =>
    indexChanges(set, "notes", "a", undefined, value as never).puts.map(({ key }) => key[2]);
  expect(keys({ title: "A" })).toEqual(['["done"]']);
  expect(keys({ listID: "l" })).toEqual(['["done"]', '["listID","done"]']);
  expect(keys({ listID: { nested: true }, done: true })).toEqual(['["done"]']);
  expect(keys(null)).toEqual([]);
  // An unchanged indexed value writes nothing; a changed one swaps its entry.
  expect(
    indexChanges(set, "notes", "a", { done: true, title: "A" }, { done: true, title: "B" }),
  ).toEqual({ puts: [], removes: [] });
  const swapped = indexChanges(set, "notes", "a", { done: true }, { done: false });
  expect([swapped.puts.map(({ key }) => key), swapped.removes]).toEqual([
    [["index", "notes", '["done"]', encodeIndexValue(false), "a"]],
    [["index", "notes", '["done"]', encodeIndexValue(true), "a"]],
  ]);
  // A failing upgrade leaves the record out of indexes instead of failing the write.
  const failing = defineIndexes(
    { notes: ["done"] },
    () => () => {
      throw new Error("broken");
    },
    () => undefined,
  );
  expect(indexChanges(failing, "notes", "a", undefined, { done: true })).toEqual({
    puts: [],
    removes: [],
  });
});

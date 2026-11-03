import { expect, test } from "vite-plus/test";
import { applyMutation, parseMutation, validateDocument } from "./state";
import type { EntityValue, Mutation } from "./state";
import { canonicalJSON } from "./storage";
import { create, increment, remove, update } from "./test-utils";

const replay = (...mutations: Mutation[]) =>
  mutations.reduce<EntityValue>(applyMutation, undefined);

test("updates merge fields in order, so different fields survive and the later write to a field wins", () => {
  expect(
    replay(
      create("a", { title: "A", done: false }),
      update("a", { title: "First" }),
      update("a", { done: true }),
    ),
  ).toEqual({ title: "First", done: true });
  expect(
    replay(
      create("a", { title: "A" }),
      update("a", { title: "First" }),
      update("a", { title: "Second" }),
    ),
  ).toEqual({ title: "Second" });
  expect(replay(create("a", { status: "x" }), update("a", { status: null }))).toEqual({
    status: null,
  });
});

test("updates can remove fields, and a later update can set them again", () => {
  const unset = (fields: string[], value = {}): Mutation =>
    ({ ...update("a", value), unset: fields }) as Mutation;
  expect(
    replay(
      create("a", { title: "A", done: true, score: 1 }),
      unset(["done", "score"], { title: "B" }),
    ),
  ).toEqual({ title: "B" });
  expect(
    replay(create("a", { title: "A", done: true }), unset(["done"]), update("a", { done: false })),
  ).toEqual({ title: "A", done: false });
  expect(replay(create("a", { title: "A" }), unset(["missing"]))).toEqual({ title: "A" });
  expect(replay(create("a", { title: "A" }), remove("a"), unset(["title"]))).toBeNull();
});

test("increments add in order, and an update to a field sets what later increments add to", () => {
  expect(
    replay(create("a", { score: 10 }), increment("a", { score: 5 }), increment("a", { score: -3 })),
  ).toEqual({ score: 12 });
  expect(
    replay(create("a", { score: 10 }), increment("a", { score: 5 }), update("a", { score: 100 })),
  ).toEqual({ score: 100 });
  expect(
    replay(create("a", { score: 10 }), update("a", { score: 100 }), increment("a", { score: 5 })),
  ).toEqual({ score: 105 });
});

test("an increment counts a missing field from zero and leaves a field without a number alone", () => {
  expect(replay(create("a", { title: "A" }), increment("a", { score: 2 }))).toEqual({
    title: "A",
    score: 2,
  });
  expect(
    replay(create("a", { title: "A", score: null }), increment("a", { title: 1, score: 1 })),
  ).toEqual({ title: "A", score: null });
  // A sum JSON can't hold leaves the field as it was, the same on every client
  expect(
    replay(create("a", { score: Number.MAX_VALUE }), increment("a", { score: Number.MAX_VALUE })),
  ).toEqual({ score: Number.MAX_VALUE });
});

test("an increment to a record that doesn't exist, or was deleted, changes nothing", () => {
  expect(replay(increment("a", { score: 1 }))).toBeUndefined();
  expect(replay(create("a", { score: 1 }), remove("a"), increment("a", { score: 1 }))).toBeNull();
});

test("deletion is permanent and creation applies only to unknown IDs", () => {
  expect(
    replay(create("a", { title: "A" }), remove("a"), update("a", { title: "Late" })),
  ).toBeNull();
  expect(
    replay(create("a", { title: "A" }), update("a", { title: "Edit" }), remove("a")),
  ).toBeNull();
  expect(replay(remove("a"), create("a", { title: "Reused" }))).toBeNull();
  expect(replay(create("a", { title: "First" }), create("a", { title: "Second" }))).toEqual({
    title: "First",
  });
  expect(replay(update("a", { title: "Before creation" }))).toBeUndefined();
});

test("canonical JSON preserves structure, null and arrays, with order-independent objects", () => {
  expect(canonicalJSON({ z: [null, { b: 2, a: 1 }], a: -0 })).toBe(
    '{"a":0,"z":[null,{"a":1,"b":2}]}',
  );
  expect(validateDocument({ z: 1, a: { y: 2, x: 3 } })).toEqual({ a: { x: 3, y: 2 }, z: 1 });
});

test("invalid mutations fail to parse so every client skips them", () => {
  expect(
    parseMutation({ kind: "update", collection: "notes", entityID: "a", value: { title: "OK" } }),
  ).toEqual({ ok: true, value: update("a", { title: "OK" }) });
  expect(
    parseMutation({ kind: "delete", collection: "notes", entityID: "a", value: "ignored" }),
  ).toEqual({ ok: true, value: remove("a") });
  expect(
    parseMutation({
      kind: "update",
      collection: "notes",
      entityID: "a",
      value: {},
      unset: ["done"],
    }),
  ).toEqual({ ok: true, value: { ...update("a", {}), unset: ["done"] } });
  expect(
    parseMutation({ kind: "increment", collection: "notes", entityID: "a", value: { score: -2 } }),
  ).toEqual({ ok: true, value: increment("a", { score: -2 }) });
  for (const input of [
    null,
    [],
    "create",
    { kind: "rename", collection: "notes", entityID: "a" },
    { kind: "create", collection: 1, entityID: "a", value: {} },
    { kind: "create", collection: "notes", entityID: "a" },
    { kind: "update", collection: "notes", entityID: "a", value: [] },
    { kind: "update", collection: "notes", entityID: null, value: {} },
    { kind: "delete", collection: "notes", entityID: "\ud800" },
    { kind: "delete", collection: "\udc00", entityID: "a" },
    { kind: "update", collection: "notes", entityID: "a", value: {}, unset: [] },
    { kind: "update", collection: "notes", entityID: "a", value: {}, unset: [1] },
    { kind: "update", collection: "notes", entityID: "a", value: {}, unset: ["done", "done"] },
    { kind: "update", collection: "notes", entityID: "a", value: { done: true }, unset: ["done"] },
    { kind: "increment", collection: "notes", entityID: "a", value: {} },
    { kind: "increment", collection: "notes", entityID: "a", value: { score: "1" } },
    { kind: "increment", collection: "notes", entityID: "a", value: { score: null } },
    { kind: "increment", collection: "notes", entityID: "a", value: [1] },
    { kind: "increment", collection: "notes", entityID: "a" },
  ])
    expect(parseMutation(input)).toMatchObject({ ok: false, error: { kind: "invalid" } });
  const cycle: Record<string, unknown> = {};
  cycle.self = cycle;
  // The last is a sparse array, whose holes JSON can't hold.
  // oxlint-disable-next-line unicorn/no-new-array
  for (const value of [undefined, NaN, Infinity, new Date(), 1n, () => {}, cycle, new Array(3)]) {
    expect(() => canonicalJSON(value as never)).toThrow();
  }
});

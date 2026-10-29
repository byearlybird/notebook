import { expect, test } from "vite-plus/test";
import { applyMutation, parseMutation, validateDocument } from "./state";
import type { EntityValue, Mutation } from "./state";
import { canonicalJSON } from "./storage";
import { create, remove, update } from "./test-utils";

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

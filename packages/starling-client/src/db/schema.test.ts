import { expect, test } from "vite-plus/test";
import { collection } from "./database";
import { createFileRef } from "./encryption";
import { isSchema, s, SchemaError } from "./schema";
import type { Infer, Input, Schema } from "./schema";

const validate = (schema: Schema, value: unknown) => schema["~standard"].validate(value);
const issues = (schema: Schema, value: unknown) => validate(schema, value).issues ?? [];

test("each schema accepts its values and rejects others, naming the path", () => {
  const cases: [Schema, unknown[], unknown[]][] = [
    [s.string(), ["", "a"], [1, null, undefined, {}]],
    [s.number(), [0, -1.5, 1e9], ["1", NaN, Infinity, null]],
    [s.boolean(), [true, false], [0, "true", null]],
    [s.null(), [null], [undefined, 0, ""]],
    [s.enum(["a", "b"]), ["a", "b"], ["c", "", 0, null]],
    [s.nullable(s.string()), [null, "a"], [undefined, 1]],
    [s.array(s.number()), [[], [1, 2]], [{}, [1, "2"], "1"]],
    [s.record(s.boolean()), [{}, { a: true }], [[], { a: 1 }, null]],
    [
      s.json(),
      [null, 1, "a", [1, { b: [null] }]],
      [undefined, NaN, () => {}, new Date(), new Array<number>(2)],
    ],
    [s.file(), [createFileRef(10, "text/plain", 10)], [{ "~file": 1 }, null, "ref"]],
  ];
  for (const [schema, valid, invalid] of cases) {
    for (const value of valid) expect(validate(schema, value)).toEqual({ value });
    for (const value of invalid) expect(issues(schema, value).length).toBeGreaterThan(0);
  }
  expect(issues(s.array(s.number()), [1, "2"])).toEqual([
    { message: "Expected a finite number", path: [1] },
  ]);
  expect(issues(s.record(s.boolean()), { a: true, b: 1 })).toEqual([
    { message: "Expected a boolean", path: ["b"] },
  ]);
  // A cycle is not JSON, and does not recurse forever.
  const cycle: Record<string, unknown> = {};
  cycle.self = cycle;
  expect(issues(s.json(), cycle)).toEqual([{ message: "Expected a JSON value", path: [] }]);
});

test("objects require declared fields, let optional ones be absent, and ignore others", () => {
  const note = s.object({
    id: s.string(),
    done: s.optional(s.boolean()),
    status: s.optional(s.nullable(s.string())),
  });
  expect(validate(note, { id: "a" })).toEqual({ value: { id: "a" } });
  expect(validate(note, { id: "a", done: true, status: null, extra: 1 }).issues).toBeUndefined();
  // Absent is fine; present and wrong is not, and undefined counts as absent.
  expect(validate(note, { id: "a", done: undefined }).issues).toBeUndefined();
  expect(issues(note, { id: "a", done: "yes" })).toEqual([
    { message: "Expected a boolean", path: ["done"] },
  ]);
  expect(issues(note, { done: true, status: 1 })).toEqual([
    { message: "Required", path: ["id"] },
    { message: "Expected a string", path: ["status"] },
  ]);
  expect(issues(note, [])).toEqual([{ message: "Expected an object", path: [] }]);
  expect(issues(s.object({ nested: note }), { nested: { done: 1 } })).toEqual([
    { message: "Required", path: ["nested", "id"] },
    { message: "Expected a boolean", path: ["nested", "done"] },
  ]);
  expect(note.fields.id).toBe(note.fields.id);
});

test("unions check the variant their tag names", () => {
  const placement = s.object({ id: s.string(), text: s.string() });
  const entry = s.union("kind", {
    note: s.object({ ...placement.fields, status: s.null() }),
    task: s.object({ ...placement.fields, status: s.enum(["open", "done"]) }),
  });
  expect(validate(entry, { kind: "note", id: "a", text: "", status: null }).issues).toBeUndefined();
  expect(
    validate(entry, { kind: "task", id: "a", text: "", status: "open" }).issues,
  ).toBeUndefined();
  expect(issues(entry, { kind: "task", id: "a", text: "", status: null })).toEqual([
    { message: "Expected one of open, done", path: ["status"] },
  ]);
  expect(issues(entry, { kind: "mood", id: "a" })).toEqual([
    { message: "Expected one of note, task", path: ["kind"] },
  ]);
  expect(issues(entry, { id: "a" })).toEqual([
    { message: "Expected one of note, task", path: ["kind"] },
  ]);
  expect(issues(entry, { kind: "constructor", id: "a" })).toHaveLength(1);
});

test("validating fills absent defaulted fields before checking them, at any depth", () => {
  let n = 0;
  const item = s.object({ id: s.default(s.string(), () => `i${++n}`), qty: s.number() });
  const order = s.object({
    id: s.string(),
    open: s.default(s.boolean(), () => true),
    items: s.default(s.array(item), () => []),
    extra: s.optional(s.record(item)),
  });
  expect(validate(order, { id: "a" })).toEqual({ value: { id: "a", open: true, items: [] } });
  expect(
    validate(order, { id: "a", open: false, items: [{ qty: 1 }, { id: "x", qty: 2 }] }),
  ).toEqual({
    value: {
      id: "a",
      open: false,
      items: [
        { id: "i1", qty: 1 },
        { id: "x", qty: 2 },
      ],
    },
  });
  expect(validate(order, { id: "a", extra: { k: { qty: 1 } } })).toMatchObject({
    value: { extra: { k: { id: "i2", qty: 1 } } },
  });
  // A default value is filled in turn, and a key such as __proto__ stays a field.
  const settings = s.object({
    settings: s.default(s.object({ id: s.default(s.string(), () => "s1") }), () => ({})),
    extra: s.record(s.string()),
  });
  const result = validate(settings, JSON.parse('{ "extra": { "__proto__": "x" } }'));
  const filled = result.issues === undefined && result.value;
  expect(filled).toEqual({ settings: { id: "s1" }, extra: JSON.parse('{ "__proto__": "x" }') });
  expect(Object.getPrototypeOf((filled as { extra: object }).extra)).toBe(Object.prototype);
  // The input is left alone.
  const input = { id: "b" };
  validate(order, input);
  expect(input).toEqual({ id: "b" });
  // A default value is checked like any other once filled.
  const wrong = s.object({ at: s.default(s.string(), () => 1 as never) });
  expect(issues(wrong, {})).toEqual([{ message: "Expected a string", path: ["at"] }]);
  type Order = Infer<typeof order>;
  type OrderInput = Input<typeof order>;
  const typed: Order = { id: "a", open: true, items: [{ id: "i", qty: 1 }] };
  void typed;
  const minimal: OrderInput = { id: "a", items: [{ qty: 1 }] };
  void minimal;
  // @ts-expect-error Defaulted fields are required on the record type.
  const missing: Order = { id: "a", items: [] };
  void missing;
  expect(() => s.default(s.optional(s.string()), () => "")).toThrow(
    "Optional and default schemas can only be fields of s.object",
  );
  // Nor can they hide inside a value's schema, where nothing is absent to fill or leave out.
  for (const wrap of [s.nullable, s.array, s.record])
    expect(() => wrap(s.default(s.string(), () => ""))).toThrow(
      "Optional and default schemas can only be fields of s.object",
    );
  expect(() => s.optional(s.default(s.string(), () => ""))).toThrow(
    "An optional field cannot have a default",
  );
  expect(() => s.default(s.string(), "" as never)).toThrow("A default needs a function");
});

test("validating calls a default only for an absent field, and checks a present one", () => {
  let created = 0;
  const note = s.object({
    id: s.default(s.string(), () => `g${++created}`),
    title: s.string(),
  });
  const value = { id: "x", title: "t" };
  expect(validate(note, value)).toEqual({ value });
  expect(issues(note, { id: 1, title: "t" })).toEqual([
    { message: "Expected a string", path: ["id"] },
  ]);
  expect(created).toBe(0);
});

test("schemas are Standard Schemas that never change a present value", () => {
  const note = s.object({ id: s.string(), tags: s.array(s.string()) });
  expect(note["~standard"].version).toBe(1);
  expect(note["~standard"].vendor).toBe("starling");
  const value = { id: "a", tags: ["x"], extra: { kept: true } };
  const result = validate(note, value);
  expect(result.issues).toBeUndefined();
  expect(result.issues === undefined && result.value).toEqual(value);
  expect(isSchema(note)).toBe(true);
  for (const other of [
    null,
    {},
    { "~standard": { version: 1, vendor: "zod", validate: () => ({ value: 1 }) } },
  ]) {
    expect(isSchema(other)).toBe(false);
  }
});

test("schemas are checked as they are built", () => {
  expect(() => s.enum([] as never)).toThrow("Enum values must be a non-empty list of strings");
  expect(() => s.array("string" as never)).toThrow("Expected a schema made with s");
  expect(() => s.object({ id: "string" as never })).toThrow("Expected a schema made with s");
  expect(() => s.union("kind", {})).toThrow("Union variants must be a non-empty record");
  expect(() => s.union("kind", { a: s.string() as never })).toThrow(
    "Union variants must be object schemas",
  );
  expect(() =>
    collection({ schema: s.array(s.object({ id: s.string() })) as never, key: "id" }),
  ).toThrow("Collection schema must be an object or a union of objects");
});

test("a schema types its records, and a collection reads its key and indexes from it", () => {
  const note = s.object({
    id: s.string<`note-${string}`>(),
    title: s.string(),
    done: s.optional(s.boolean()),
    status: s.nullable(s.enum(["open", "closed"])),
    tags: s.array(s.string()),
    meta: s.record(s.json()),
  });
  type Note = Infer<typeof note>;
  const typed: Note = {
    id: "note-1",
    title: "",
    status: "open",
    tags: [],
    meta: { any: [1, "two"] },
  };
  void typed;
  // @ts-expect-error The ID is branded by its type parameter.
  const wrongID: Note = { id: "1", title: "", status: null, tags: [], meta: {} };
  void wrongID;
  // @ts-expect-error Optional fields may be absent; others may not.
  const missing: Note = { id: "note-1", status: null, tags: [], meta: {} };
  void missing;
  // @ts-expect-error An enum admits only its values.
  const badStatus: Note = { id: "note-1", title: "", status: "late", tags: [], meta: {} };
  void badStatus;
  const entry = s.union("kind", {
    note: s.object({ id: s.string() }),
    task: s.object({ id: s.string(), due: s.string() }),
  });
  type Entry = Infer<typeof entry>;
  const task: Entry = { kind: "task", id: "a", due: "today" };
  const kind: "note" | "task" = task.kind;
  void kind;
  // @ts-expect-error A variant's fields go with its tag.
  const mixed: Entry = { kind: "note", id: "a", due: "today" };
  void mixed;
  const notes = collection({ schema: note, key: "id", indexes: ["done", ["status", "title"]] });
  expect(isSchema(notes.schema)).toBe(true);
  // @ts-expect-error Index fields come from the schema.
  void (() => collection({ schema: note, key: "id", indexes: ["missing"] }));
  // @ts-expect-error The key must name a string field.
  void (() => collection({ schema: note, key: "tags" }));
  const error = new SchemaError("notes", [{ message: "Required", path: ["title"] }]);
  expect(error.message).toBe("Invalid notes record: title: Required");
});

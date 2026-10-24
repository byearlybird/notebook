import { expect, test } from "vite-plus/test";
import { collection } from "./database";
import { isRecordType, type } from "./schema";

test("type() names a record type that collections read their key and indexes from", () => {
  const notes = collection({
    schema: type<{ id: string; title: string }>(),
    key: "id",
    indexes: ["title"],
  });
  expect(isRecordType(notes.schema)).toBe(true);
  // @ts-expect-error Index fields come from the record type.
  void (() => collection({ schema: type<{ id: string }>(), key: "id", indexes: ["missing"] }));
});

test("only values made by type() name record types", () => {
  for (const value of [
    null,
    undefined,
    {},
    { "~record": {} },
    { "~standard": { version: 1, validate: () => ({ value: 1 }) } },
  ]) {
    expect(isRecordType(value)).toBe(false);
  }
});

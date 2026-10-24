import { expect, test } from "vite-plus/test";
import {
  describeParseError,
  isRecord,
  orThrow,
  parseArray,
  parseCount,
  parseNullable,
  parseOneOf,
  parseString,
} from "../src/parse";

test("parseCount accepts safe integers of at least min", () => {
  expect(parseCount(3, "count")).toEqual({ ok: true, value: 3 });
  expect(parseCount(0, "page", 1)).toEqual({
    ok: false,
    error: { kind: "too-small", label: "page", min: 1 },
  });
  expect(parseCount(1.5, "count").ok).toBe(false);
  expect(parseCount("3", "count").ok).toBe(false);
});

test("describeParseError gives each kind a sentence", () => {
  expect(describeParseError({ kind: "invalid", label: "entry ID" })).toBe("Invalid entry ID");
  expect(describeParseError({ kind: "too-small", label: "page", min: 1 })).toBe(
    "Page must be a safe integer of at least 1",
  );
  expect(
    describeParseError({ kind: "out-of-range", label: "a part number", min: 1, max: 10 }),
  ).toBe("A part number must be from 1 to 10");
  expect(describeParseError({ kind: "too-large", label: "a payload", max: 4, unit: "bytes" })).toBe(
    "A payload can be at most 4 bytes",
  );
  expect(describeParseError({ kind: "out-of-order", label: "mutation IDs" })).toBe(
    "Mutation IDs must increase",
  );
  expect(describeParseError({ kind: "unencrypted" })).toBe(
    "Invalid key ID: payloads must be encrypted",
  );
});

test("orThrow unwraps an Ok and throws a TypeError naming what failed", () => {
  expect(orThrow(parseCount(2, "count"), "Response")).toBe(2);
  expect(() => orThrow(parseCount(-1, "count"), "Response")).toThrow(
    new TypeError("Response: Count must be a safe integer of at least 0"),
  );
});

test("isRecord accepts objects that are not arrays", () => {
  expect(isRecord({ a: 1 })).toBe(true);
  expect(isRecord([])).toBe(false);
  expect(isRecord(null)).toBe(false);
  expect(isRecord("x")).toBe(false);
});

test("parseOneOf accepts only the listed values", () => {
  const units = ["kg", "lbs"] as const;

  expect(parseOneOf(units, "kg", "weight unit")).toEqual({ ok: true, value: "kg" });
  expect(parseOneOf(units, "stone", "weight unit")).toEqual({
    ok: false,
    error: { kind: "invalid", label: "weight unit" },
  });
});

test("parseArray parses every item, or fails with the first item's error", () => {
  const counts = (value: unknown) =>
    parseArray(value, (item) => parseCount(item, "count"), "counts");

  expect(counts([1, 2])).toEqual({ ok: true, value: [1, 2] });
  expect(counts([1, -1, "x"])).toEqual({
    ok: false,
    error: { kind: "too-small", label: "count", min: 0 },
  });
  expect(counts("1, 2")).toEqual({ ok: false, error: { kind: "invalid", label: "counts" } });
});

test("parseString accepts only strings", () => {
  expect(parseString("bench", "name")).toEqual({ ok: true, value: "bench" });
  expect(parseString(3, "name")).toEqual({ ok: false, error: { kind: "invalid", label: "name" } });
});

test("parseNullable passes null through and parses anything else", () => {
  const name = (value: unknown) => parseNullable(value, (item) => parseString(item, "name"));

  expect(name(null)).toEqual({ ok: true, value: null });
  expect(name("bench")).toEqual({ ok: true, value: "bench" });
  expect(name(undefined)).toEqual({ ok: false, error: { kind: "invalid", label: "name" } });
});

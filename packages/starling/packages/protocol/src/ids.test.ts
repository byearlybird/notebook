import { expect, test } from "vite-plus/test";
import {
  describeParseError,
  newBlobID,
  newKeyID,
  orThrow,
  nextSeq,
  parseBlobID,
  parseCiphertext,
  parseEpoch,
  parseKeyID,
  parseSeq,
  parseSpaceID,
  MAX_PAYLOAD_BYTES,
} from "./ids";
import { absurd } from "./result";

test("a value parses to itself, branded, or fails saying why", () => {
  expect(parseSpaceID("space-1")).toEqual({ ok: true, value: "space-1" });
  for (const bad of ["", 7, null, "x".repeat(129)])
    expect(parseSpaceID(bad)).toEqual({ ok: false, error: { kind: "invalid", label: "space ID" } });
  expect(parseSeq(0)).toEqual({ ok: true, value: 0 });
  expect(parseSeq(-1, "segment end")).toEqual({
    ok: false,
    error: { kind: "too-small", label: "segment end", min: 0 },
  });
  expect(parseEpoch(0)).toMatchObject({ ok: false });
  expect(parseEpoch(1.5)).toMatchObject({ ok: false });
  expect(parseCiphertext("x".repeat(MAX_PAYLOAD_BYTES + 1))).toMatchObject({
    ok: false,
    error: { kind: "too-large" },
  });
  expect(parseBlobID(newBlobID())).toMatchObject({ ok: true });
  expect(parseBlobID("too short")).toMatchObject({ ok: false });
  expect(parseKeyID(newKeyID())).toMatchObject({ ok: true });
  for (const bad of ["", "has space", "x".repeat(65)])
    expect(parseKeyID(bad)).toMatchObject({ ok: false });
});

test("new values pass their own checks", () => {
  const start = parseSeq(0);
  if (!start.ok) throw new Error("Expected a position");
  expect(nextSeq(start.value)).toBe(1);
});

test("parse errors read as sentences", () => {
  expect(describeParseError({ kind: "invalid", label: "device ID" })).toBe("Invalid device ID");
  expect(describeParseError({ kind: "too-small", label: "epoch", min: 1 })).toBe(
    "Epoch must be a safe integer of at least 1",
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

test("orThrow returns an Ok's value and throws an Err as a TypeError saying what failed and why", () => {
  expect(orThrow(parseEpoch(2), "Invalid response")).toBe(2);
  expect(() => orThrow(parseEpoch(0), "Invalid response")).toThrow(
    new TypeError("Invalid response: Epoch must be a safe integer of at least 1"),
  );
});

test("absurd fails when a value reaches a case no type allows", () => {
  expect(() => absurd({ kind: "new" } as never)).toThrow('Unhandled case: {"kind":"new"}');
});

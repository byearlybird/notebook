import { expect, test } from "vite-plus/test";
import {
  newKeyID,
  nextSeq,
  parseCiphertext,
  parseEpoch,
  parseKeyID,
  parseSeq,
  parseSpaceID,
  MAX_PAYLOAD_BYTES,
} from "./ids";

test("a value parses to itself, branded, or fails saying why", () => {
  expect(parseSpaceID("space-1")).toEqual({ ok: true, value: "space-1" });
  for (const bad of ["", 7, null, "x".repeat(129)])
    expect(parseSpaceID(bad)).toEqual({ ok: false, error: { kind: "invalid", label: "space ID" } });
  expect(parseSeq(0)).toEqual({ ok: true, value: 0 });
  expect(parseSeq(-1, "head")).toEqual({
    ok: false,
    error: { kind: "too-small", label: "head", min: 0 },
  });
  expect(parseEpoch(0)).toMatchObject({ ok: false });
  expect(parseEpoch(1.5)).toMatchObject({ ok: false });
  expect(parseCiphertext("x".repeat(MAX_PAYLOAD_BYTES + 1))).toMatchObject({
    ok: false,
    error: { kind: "too-large" },
  });
  expect(parseKeyID(newKeyID())).toMatchObject({ ok: true });
  for (const bad of ["", "has space", "x".repeat(65)])
    expect(parseKeyID(bad)).toMatchObject({ ok: false });
});

test("new values pass their own checks", () => {
  const start = parseSeq(0);
  if (!start.ok) throw new Error("Expected a position");
  expect(nextSeq(start.value)).toBe(1);
});

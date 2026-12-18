import { expect, test } from "vite-plus/test";
import { newDatabaseID, newKeyID, parseDatabaseID, parseKeyID, parseSpaceID } from "./ids";

test("a value parses to itself, branded, or fails saying why", () => {
  expect(parseSpaceID("space-1")).toEqual({ ok: true, value: "space-1" });
  for (const bad of ["", 7, null, "x".repeat(129)])
    expect(parseSpaceID(bad)).toEqual({ ok: false, error: { kind: "invalid", label: "space ID" } });
  expect(parseKeyID(newKeyID())).toMatchObject({ ok: true });
  for (const bad of ["", "has space", "x".repeat(65)])
    expect(parseKeyID(bad)).toMatchObject({ ok: false });
  expect(parseDatabaseID(newDatabaseID())).toMatchObject({ ok: true });
  for (const bad of ["", "a/b", "x".repeat(65), 7])
    expect(parseDatabaseID(bad)).toMatchObject({ ok: false });
});

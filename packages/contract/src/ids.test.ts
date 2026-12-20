import { expect, test } from "vite-plus/test";
import { DatabaseIDSchema, KeyIDSchema, newDatabaseID, newKeyID } from "./ids";

test("an ID made here is accepted, and a malformed one refused", () => {
  expect(KeyIDSchema.safeParse(newKeyID()).success).toBe(true);
  for (const bad of ["", "has space", "x".repeat(65)])
    expect(KeyIDSchema.safeParse(bad).success).toBe(false);
  expect(DatabaseIDSchema.safeParse(newDatabaseID()).success).toBe(true);
  for (const bad of ["", "a/b", "x".repeat(65), 7])
    expect(DatabaseIDSchema.safeParse(bad).success).toBe(false);
});

import { afterEach, beforeEach, expect, test } from "vite-plus/test";
import { dayKey, entryID, openTestNotebook } from "./test-utils";
import type { TestNotebook } from "./test-utils";

let space: TestNotebook;

beforeEach(async () => {
  space = await openTestNotebook();
});

afterEach(() => space.close());

// Entries stored before the union moved from `type` to `kind` had no `kind`,
// and every switch over one threw, generating a week recap among them.
test("entries stored with `type` read with `kind`, and a `kind` written since wins", async () => {
  const legacy = {
    id: entryID("legacy"),
    createdAt: "2026-10-15T18:41:50.692Z",
    date: dayKey("2026-10-15"),
    period: "day",
    sortKey: "a0",
    parentId: null,
    type: "note",
    text: "DIST-398",
    status: null,
  };
  // As another device wrote it: writes here are checked against today's shape, pulled changes are not.
  await space.receive({
    kind: "create",
    collection: "entries",
    entityID: legacy.id,
    value: legacy,
  });

  expect((await space.get("entries", entryID("legacy")))?.kind).toBe("note");

  await space.update("entries", entryID("legacy"), { kind: "task", status: "incomplete" });
  expect((await space.get("entries", entryID("legacy")))?.kind).toBe("task");
});

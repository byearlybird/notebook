import { afterEach, beforeEach, expect, test } from "vite-plus/test";
import type { NotebookSpace, StoredEntry } from "../src/db";
import { dayKey, entryID, openTestNotebook } from "./test-utils";

let space: NotebookSpace;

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
  await space.insert("entries", legacy as unknown as StoredEntry);

  expect((await space.get("entries", entryID("legacy")))?.kind).toBe("note");

  await space.update("entries", entryID("legacy"), { kind: "task", status: "incomplete" });
  expect((await space.get("entries", entryID("legacy")))?.kind).toBe("task");
});

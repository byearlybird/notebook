import { httpRelay } from "@byearlybird/starling-client";
import { memoryStorage, openSpace } from "@byearlybird/starling-client/testing";
import { afterEach, beforeEach, expect, test } from "vite-plus/test";
import { collections, wholeEntries, type NotebookSpace } from "../src/db.ts";
import type { Entry } from "../src/entries/entry-schema.ts";
import { pinnedWeekPlacements, pinWeekEntries } from "../src/entries/pin-week-entries.ts";
import { entryID } from "./test-utils.ts";

/** A note filed under the week starting Sunday 2026-08-30, created at 9am local on day. */
function weekEntry(id: string, parentId: string | null, day: number): Entry {
  return {
    id: entryID(id),
    text: id,
    createdAt: new Date(2026, 8, day, 9).toISOString(),
    date: "2026-08-30",
    sortKey: "a0",
    parentId: parentId === null ? null : entryID(parentId),
    pinned: false,
    collapsed: false,
    kind: "note",
    status: null,
  };
}

test("a week entry is pinned on the local day it was created, its children filed with it", () => {
  const placements = pinnedWeekPlacements([
    weekEntry("root", null, 1),
    weekEntry("child", "root", 3),
    weekEntry("grandchild", "child", 5),
  ]);

  expect(Object.fromEntries(placements)).toEqual({
    root: { date: "2026-09-01", pinned: true },
    child: { date: "2026-09-01", pinned: false },
    grandchild: { date: "2026-09-01", pinned: false },
  });
});

test("a week entry whose parent is gone is pinned as the root of its own tree", () => {
  const placements = pinnedWeekPlacements([
    weekEntry("orphan", "deleted", 2),
    weekEntry("child", "orphan", 4),
  ]);

  expect(placements.get(entryID("orphan"))).toEqual({ date: "2026-09-02", pinned: true });
  expect(placements.get(entryID("child"))).toEqual({ date: "2026-09-02", pinned: false });
});

test("a cycle of parents becomes one pinned tree, as the views show it", () => {
  const placements = pinnedWeekPlacements([weekEntry("a", "b", 1), weekEntry("b", "a", 2)]);

  expect(Object.fromEntries(placements)).toEqual({
    a: { date: "2026-09-01", pinned: true },
    b: { date: "2026-09-01", pinned: false },
  });
});

test("a week entry whose creation time doesn't parse keeps its day", () => {
  const placements = pinnedWeekPlacements([{ ...weekEntry("odd", null, 1), createdAt: "" }]);

  expect(placements.get(entryID("odd"))).toEqual({ date: "2026-08-30", pinned: true });
});

let space: NotebookSpace;

beforeEach(async () => {
  space = await openSpace({
    storage: memoryStorage(),
    relay: httpRelay({ url: "http://localhost/relay/" }),
    collections,
  });
});

afterEach(() => space.close());

test("pinWeekEntries converts stored week entries once, leaving day entries alone", async () => {
  const day = { ...weekEntry("day", null, 3), date: "2026-09-03", period: "day" } as const;
  await space.transaction(async (tx) => {
    // As versions before pinning stored them.
    await tx.insert("entries", { ...weekEntry("root", null, 1), period: "week" });
    await tx.insert("entries", { ...weekEntry("child", "root", 4), period: "week" });
    await tx.insert("entries", day);
  });

  await pinWeekEntries(space);
  const read = async () =>
    Object.fromEntries(
      wholeEntries(await space.query("entries")).map(({ id, date, pinned }) => [
        id,
        { date, pinned },
      ]),
    );
  expect(await read()).toEqual({
    root: { date: "2026-09-01", pinned: true },
    child: { date: "2026-09-01", pinned: false },
    day: { date: "2026-09-03", pinned: false },
  });

  // Unpinned since, it stays unpinned when the notebook opens again.
  await space.update("entries", entryID("root"), { pinned: false });
  await pinWeekEntries(space);
  expect((await read()).root).toEqual({ date: "2026-09-01", pinned: false });
});

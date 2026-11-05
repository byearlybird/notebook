import { expect, test } from "vite-plus/test";
import type { Entry } from "../src/entries/entry-schema";
import { pinnedWeekPlacements } from "../src/backup/pin-week-entries";
import { dayKey, entryID } from "../src/testing";

/** A note filed under the week starting Sunday 2026-08-30, created at 9am local on day. */
function weekEntry(id: string, parentId: string | null, day: number): Entry {
  return {
    id: entryID(id),
    text: id,
    createdAt: new Date(2026, 8, day, 9).toISOString(),
    date: dayKey("2026-08-30"),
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
    root: { date: dayKey("2026-09-01"), pinned: true },
    child: { date: dayKey("2026-09-01"), pinned: false },
    grandchild: { date: dayKey("2026-09-01"), pinned: false },
  });
});

test("a week entry whose parent is gone is pinned as the root of its own tree", () => {
  const placements = pinnedWeekPlacements([
    weekEntry("orphan", "deleted", 2),
    weekEntry("child", "orphan", 4),
  ]);

  expect(placements.get(entryID("orphan"))).toEqual({ date: dayKey("2026-09-02"), pinned: true });
  expect(placements.get(entryID("child"))).toEqual({ date: dayKey("2026-09-02"), pinned: false });
});

test("a cycle of parents becomes one pinned tree, as the views show it", () => {
  const placements = pinnedWeekPlacements([weekEntry("a", "b", 1), weekEntry("b", "a", 2)]);

  expect(Object.fromEntries(placements)).toEqual({
    a: { date: dayKey("2026-09-01"), pinned: true },
    b: { date: dayKey("2026-09-01"), pinned: false },
  });
});

test("a week entry whose creation time doesn't parse keeps its day", () => {
  const placements = pinnedWeekPlacements([{ ...weekEntry("odd", null, 1), createdAt: "" }]);

  expect(placements.get(entryID("odd"))).toEqual({ date: dayKey("2026-08-30"), pinned: true });
});

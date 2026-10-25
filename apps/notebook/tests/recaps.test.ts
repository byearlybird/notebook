import { afterEach, beforeEach, expect, test } from "vite-plus/test";
import type { NotebookSpace } from "../src/db";
import { localDayKey, orThrow } from "@studio/utils";
import type { DayKey } from "@studio/utils";
import { withContent } from "../src/entries/entry-model";
import type { Content, EntryDay, EntryNode } from "../src/entries/entry-model";
import { createRecapActions } from "../src/recaps/recap-actions";
import { parseRecapID, parseRecapResponse } from "../src/recaps/recap-schema";
import type { Recap } from "../src/recaps/recap-schema";
import { canRecap, newestByWeek, weekOutline } from "../src/recaps/recap-week";
import { dayKey, entryID, openTestNotebook } from "./test-utils";

/** A week of days from Monday 2026-10-12, with entries on the days given. */
function week(entriesByDay: Record<number, EntryNode[]> = {}): EntryDay[] {
  return Array.from({ length: 7 }, (_, offset) => {
    const date = new Date(2026, 9, 12 + offset);
    return { key: localDayKey(date), date, entries: entriesByDay[offset] ?? [] };
  });
}

/** A root saying content, with children nested under it. */
function node(content: Content, children: EntryNode[] = []): EntryNode {
  const placement = {
    id: entryID(content.text),
    createdAt: "2026-10-12T09:00:00.000Z",
    date: dayKey("2026-10-12"),
    sortKey: "a0",
    parentId: null,
    pinned: false,
    collapsed: false,
  };
  return { ...withContent(placement, content), children };
}

const recapID = (value: string) => orThrow(parseRecapID(value), "Test recap ID");

test("weekOutline writes a heading per day written in, with tasks and moods marked", () => {
  const outline = weekOutline(
    week({
      0: [
        node({ kind: "note", text: "Farmers market", status: null }, [
          node({ kind: "note", text: "Peaches are done\nApples now", status: null }),
        ]),
        node({ kind: "mood", text: "Tired", status: null }),
      ],
      6: [
        node({ kind: "task", text: "Send the plan", status: "complete" }),
        node({ kind: "task", text: "Book flights", status: "incomplete" }),
        node({ kind: "task", text: "Call Sam", status: "cancelled" }),
      ],
    }),
  );

  expect(outline).toBe(
    [
      "## Monday, October 12",
      "- Farmers market",
      "  - Peaches are done",
      "    Apples now",
      "- Mood: Tired",
      "",
      "## Sunday, October 18",
      "- [x] Send the plan",
      "- [ ] Book flights",
      "- [-] Call Sam",
    ].join("\n"),
  );
  expect(weekOutline(week())).toBe("");
});

test("canRecap offers a week once its Sunday comes, and only if something was written", () => {
  const monday = new Date(2026, 9, 12);
  const written = week({ 2: [node({ kind: "note", text: "x", status: null })] });

  expect(canRecap(monday, new Date(2026, 9, 17, 23), written)).toBe(false);
  expect(canRecap(monday, new Date(2026, 9, 18), written)).toBe(true);
  expect(canRecap(monday, new Date(2026, 9, 23), written)).toBe(true);
  expect(canRecap(monday, new Date(2026, 9, 23), week())).toBe(false);
});

test("newestByWeek keeps each week's newest recap", () => {
  const recap = (id: string, weekStart: DayKey, generatedAt: string): Recap => ({
    id: recapID(id),
    weekStart,
    summary: id,
    generatedAt,
    collapsed: false,
  });
  const older = recap("older", dayKey("2026-10-12"), "2026-10-18T09:00:00.000Z");
  const newer = recap("newer", dayKey("2026-10-12"), "2026-10-23T09:00:00.000Z");
  const other = recap("other", dayKey("2026-10-05"), "2026-10-10T09:00:00.000Z");

  expect(newestByWeek([newer, older, other])).toEqual(
    new Map([
      [dayKey("2026-10-12"), newer],
      [dayKey("2026-10-05"), other],
    ]),
  );
});

test("parseRecapResponse reads a trimmed summary and refuses anything else", () => {
  expect(parseRecapResponse({ summary: " A slow week. \n" })).toEqual({
    ok: true,
    value: "A slow week.",
  });
  for (const reply of [null, {}, { summary: 3 }, { summary: "  " }]) {
    expect(parseRecapResponse(reply).ok).toBe(false);
  }
});

let space: NotebookSpace;

beforeEach(async () => {
  space = await openTestNotebook();
});

afterEach(() => space.close());

test("a folded recap unfolds when the week is recapped again", async () => {
  const recaps = createRecapActions(space);
  await recaps.saveRecap(dayKey("2026-10-12"), "First", new Date(2026, 9, 19));
  const [recap] = await space.query("recaps");

  await recaps.setCollapsed(recap!.id, true);
  expect(await space.query("recaps")).toMatchObject([{ collapsed: true }]);

  await recaps.saveRecap(dayKey("2026-10-12"), "Second", new Date(2026, 9, 23));
  expect(await space.query("recaps")).toMatchObject([{ summary: "Second", collapsed: false }]);
});

test("recapping a week again replaces its recap, and deleting removes every copy", async () => {
  const recaps = createRecapActions(space);
  await recaps.saveRecap(dayKey("2026-10-12"), "First", new Date(2026, 9, 18));
  await recaps.saveRecap(dayKey("2026-10-12"), "Second", new Date(2026, 9, 23));
  await recaps.saveRecap(dayKey("2026-10-05"), "Other week", new Date(2026, 9, 11));

  const stored = await space.query("recaps");
  expect(stored.map(({ weekStart, summary }) => ({ weekStart, summary }))).toEqual(
    expect.arrayContaining([
      { weekStart: dayKey("2026-10-12"), summary: "Second" },
      { weekStart: dayKey("2026-10-05"), summary: "Other week" },
    ]),
  );
  expect(stored).toHaveLength(2);

  // As another device's recap of the same week would arrive before syncing settled it.
  await space.insert("recaps", { ...stored[0]!, id: recapID("from-elsewhere") });
  await recaps.deleteRecap(stored[0]!.weekStart);

  expect(await space.query("recaps")).toEqual([stored[1]]);
});

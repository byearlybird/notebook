import { afterEach, beforeEach, expect, test } from "bun:test";
import { localDayKey } from "../src/utils/date";
import type { DayKey } from "../src/utils/date";
import { withContent } from "../src/libs/entries/entry-model";
import type { Content, EntryDay, EntryNode } from "../src/libs/entries/entry-model";
import type { HabitLane } from "../src/libs/habits/habit-lanes";
import type { Habit } from "../src/libs/habits/habit-schema";
import type { Recap } from "../src/libs/recaps/recap-schema";
import { canRecap, newestByWeek, weekOutline } from "../src/libs/recaps/recap-week";
import { dayKey, notebookActions, openTestNotebook, placement } from "./testing";
import type { TestNotebook } from "./testing";

function week(entriesByDay: Record<number, EntryNode[]> = {}): EntryDay[] {
  return Array.from({ length: 7 }, (_, offset) => {
    const date = new Date(2026, 9, 12 + offset);
    return { key: localDayKey(date), date, entries: entriesByDay[offset] ?? [] };
  });
}

function node(content: Content, children: EntryNode[] = []): EntryNode {
  const placed = placement({ date: dayKey("2026-10-12") });
  return { ...withContent(placed, content), children };
}

function lane(name: string, doneCount: number): HabitLane {
  const habit: Habit = {
    id: name,
    name,
    icon: "run",
    createdAt: "2026-10-01T00:00:00.000Z",
  };
  return { habit, doneCount };
}

test("weekOutline writes a heading per day written in, with tasks marked, then the habits done", () => {
  const outline = weekOutline(
    week({
      0: [
        node({ kind: "note", text: "Farmers market", status: null }, [
          node({ kind: "note", text: "Peaches are done\nApples now", status: null }),
        ]),
        node({ kind: "note", text: "Tired", status: null }),
      ],
      6: [
        node({ kind: "task", text: "Send the plan", status: "complete" }),
        node({ kind: "task", text: "Book flights", status: "incomplete" }),
      ],
    }),
    [lane("Run", 4), lane("Read", 1)],
  );

  expect(outline).toBe(
    [
      "## Monday, October 12",
      "- Farmers market",
      "  - Peaches are done",
      "    Apples now",
      "- Tired",
      "",
      "## Sunday, October 18",
      "- [x] Send the plan",
      "- [ ] Book flights",
      "",
      "## Habits",
      "- Run: done 4 days",
      "- Read: done 1 day",
    ].join("\n"),
  );
  expect(weekOutline(week(), [lane("Run", 2)])).toBe(
    ["## Habits", "- Run: done 2 days"].join("\n"),
  );
  expect(weekOutline(week(), [])).toBe("");
});

test("canRecap offers a week once its Sunday comes, and only if something was written or a habit done", () => {
  const monday = new Date(2026, 9, 12);
  const written = week({ 2: [node({ kind: "note", text: "x", status: null })] });

  const sunday = new Date(2026, 9, 18);

  expect(canRecap(monday, new Date(2026, 9, 17, 23), written, [])).toBe(false);
  expect(canRecap(monday, sunday, written, [])).toBe(true);
  expect(canRecap(monday, new Date(2026, 9, 23), written, [])).toBe(true);
  expect(canRecap(monday, sunday, week(), [])).toBe(false);
  expect(canRecap(monday, sunday, week(), [lane("Run", 1)])).toBe(true);
});

test("newestByWeek keeps each week's newest recap", () => {
  const recap = (id: string, weekStart: DayKey, generatedAt: string): Recap => ({
    id,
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

let space: TestNotebook;

beforeEach(async () => {
  space = await openTestNotebook();
});

afterEach(() => space.close());

const storedRecaps = async () =>
  (await space.query("recaps"))
    .map(({ weekStart, summary, collapsed }) => ({ weekStart, summary, collapsed }))
    .sort((a, b) => a.weekStart.localeCompare(b.weekStart));

test("recapping a week again replaces its recap, unfolded, and leaves other weeks alone", async () => {
  const recaps = notebookActions(space);
  await recaps.saveRecap(dayKey("2026-10-12"), "First", new Date(2026, 9, 18).toISOString());
  await recaps.saveRecap(dayKey("2026-10-05"), "Other week", new Date(2026, 9, 11).toISOString());
  const first = (await space.query("recaps")).find(({ summary }) => summary === "First");
  await recaps.setRecapCollapsed(first!.id, true);

  await recaps.saveRecap(dayKey("2026-10-12"), "Second", new Date(2026, 9, 23).toISOString());

  expect(await storedRecaps()).toEqual([
    { weekStart: dayKey("2026-10-05"), summary: "Other week", collapsed: false },
    { weekStart: dayKey("2026-10-12"), summary: "Second", collapsed: false },
  ]);
});

test("deleting a week's recap removes every copy of it, as when two devices both recapped it", async () => {
  const recaps = notebookActions(space);
  await recaps.saveRecap(dayKey("2026-10-12"), "Here", new Date(2026, 9, 18).toISOString());
  await recaps.saveRecap(dayKey("2026-10-05"), "Other week", new Date(2026, 9, 11).toISOString());
  const [here] = await space.query("recaps", { where: { weekStart: dayKey("2026-10-12") } });
  await space.insert("recaps", { ...here!, id: "from-elsewhere", summary: "Elsewhere" });

  await recaps.deleteRecap(dayKey("2026-10-12"));

  expect(await storedRecaps()).toEqual([
    { weekStart: dayKey("2026-10-05"), summary: "Other week", collapsed: false },
  ]);
});

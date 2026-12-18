import { expect, test } from "vite-plus/test";
import { notebookMarkdown } from "../src/backup/notebook-markdown";
import { withContent } from "../src/entries/entry-model";
import type { Content } from "../src/entries/entry-model";
import type { Entry } from "../src/entries/entry-schema";
import { newHabitID } from "../src/habits/habit-schema";
import type { Habit, HabitCompletion } from "../src/habits/habit-schema";
import { dayKey, entryID } from "./testing";

const now = new Date(2026, 11, 18, 12);

function entry(
  id: string,
  date: string,
  sortKey: string,
  content: Content,
  parentId: string | null = null,
): Entry {
  const placement = {
    id: entryID(id),
    createdAt: "2026-12-01T09:00:00.000Z",
    date: dayKey(date),
    sortKey,
    parentId: parentId === null ? null : entryID(parentId),
    pinned: false,
    collapsed: false,
  };
  return withContent(placement, content);
}

const note = (text: string) => ({ kind: "note", text, status: null }) as const;
const task = (text: string, done = false) =>
  ({ kind: "task", text, status: done ? "complete" : "incomplete" }) as const;

function habit(name: string, createdOn: Date): Habit {
  return {
    id: newHabitID(),
    name,
    icon: "run",
    createdAt: createdOn.toISOString(),
  };
}

const done = (habitOf: Habit, date: string): HabitCompletion => ({
  id: crypto.randomUUID(),
  habitId: habitOf.id,
  date: dayKey(date),
});

test("writes each day under its own heading, oldest first, with entries nested and habits as tasks", () => {
  const run = habit("Run", new Date(2025, 0, 1, 12));
  const read = habit("Read", new Date(2025, 0, 1, 12));
  const markdown = notebookMarkdown(
    "Notebook",
    {
      entries: [
        entry("b", "2026-12-18", "a1", task("Book train")),
        entry("a", "2026-12-18", "a0", note("Cabin trip\nsecond line")),
        entry("c", "2026-12-17", "a1", task("Send invoice", true)),
        entry("d", "2026-12-17", "a0", note("Call the dentist")),
        entry("e", "2026-12-17", "a0", task("Follow up Friday"), "c"),
        entry("f", "2025-12-19", "a0", note("Last year")),
      ],
      habits: [run, read],
      completions: [done(run, "2026-12-17"), done(read, "2026-12-18")],
    },
    now,
  );

  expect(markdown).toBe(
    [
      "# Notebook",
      "",
      "## Friday, December 19, 2025",
      "",
      "- Last year",
      "- [ ] Run",
      "- [ ] Read",
      "",
      "## Thursday, December 17",
      "",
      "- Call the dentist",
      "- [x] Send invoice",
      "  - [ ] Follow up Friday",
      "- [x] Run",
      "- [ ] Read",
      "",
      "## Friday, December 18",
      "",
      "- Cabin trip",
      "  second line",
      "- [ ] Book train",
      "- [ ] Run",
      "- [x] Read",
      "",
    ].join("\n"),
  );
});

test("a habit shows from the day it was added, and earlier only on a day it was done", () => {
  const stretch = habit("Stretch", new Date(2026, 11, 18, 8));
  const markdown = notebookMarkdown(
    "Notebook",
    {
      entries: [entry("a", "2026-12-16", "a0", note("Before"))],
      habits: [stretch],
      completions: [done(stretch, "2026-12-17")],
    },
    now,
  );

  expect(markdown).toBe(
    [
      "# Notebook",
      "",
      "## Wednesday, December 16",
      "",
      "- Before",
      "",
      "## Thursday, December 17",
      "",
      "- [x] Stretch",
      "",
    ].join("\n"),
  );
});

test("the heading is the notebook's name, and a completion whose habit was deleted adds nothing", () => {
  const gone = habit("Gone", new Date(2026, 0, 1));
  const markdown = notebookMarkdown(
    "Work",
    { entries: [], habits: [], completions: [done(gone, "2026-12-17")] },
    now,
  );

  expect(markdown).toBe("# Work\n");
});

import { formatCalendarDate, localDayFromKey, localDayKey } from "@studio/utils";
import { entryLines, entryTreeLines } from "../libs/entries/entry-markdown";
import { compareEntries } from "../libs/entries/entry-model";
import { homeDays } from "../libs/entries/entry-queries";
import type { Entry } from "../libs/entries/entry-schema";
import { habitsByDay } from "../libs/habits/habit-queries";
import type { Habit, HabitCompletion } from "../libs/habits/habit-schema";

export type MarkdownSource = {
  entries: Entry[];
  /** In the order the app lists them. */
  habits: Habit[];
  completions: HabitCompletion[];
};

/**
 * One heading per day with entries or a habit done, oldest first. A day lists every habit that
 * existed on it, ticked or not, after its entries; a habit alone never adds a day.
 */
export function notebookMarkdown(
  notebookName: string,
  { entries, habits, completions }: MarkdownSource,
  now: Date,
): string {
  const dayKeys = [
    ...new Set([...entries.map((entry) => entry.date), ...completions.map((done) => done.date)]),
  ].toSorted();
  // homeDays keeps the order it is given for siblings.
  const days = homeDays(entries.toSorted(compareEntries), dayKeys.map(localDayFromKey));
  const dayHabits = habitsByDay({ habits, completions }, dayKeys);

  const lines = [`# ${notebookName}`];
  for (const day of days) {
    // A completion of a deleted habit, or an entry nested under a root on another day, adds none.
    const listed = (dayHabits.get(day.key) ?? []).filter(
      ({ habit, done }) => done || localDayKey(new Date(habit.createdAt)) <= day.key,
    );
    if (day.entries.length === 0 && !listed.some(({ done }) => done)) continue;
    const heading = formatCalendarDate(day.date, { month: "long", weekday: true, now });
    lines.push("", `## ${heading}`, "");
    for (const entry of day.entries) lines.push(...entryTreeLines(entry));
    for (const { habit, done } of listed) {
      const status = done ? "complete" : "incomplete";
      lines.push(...entryLines({ kind: "task", text: habit.name, status }, 0));
    }
  }
  return `${lines.join("\n")}\n`;
}

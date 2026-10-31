import { absurd, addDays, formatDateRange, localDayKey } from "@studio/utils";
import type { DayKey } from "@studio/utils";
import type { EntryDay, EntryNode } from "@studio/notebook-core/entries/entry-model";
import type { TaskStatus } from "@studio/notebook-core/entries/entry-schema";
import type { HabitLane } from "@studio/notebook-core/habits/habit-lanes";
import type { Recap } from "@studio/notebook-core/recaps/recap-schema";

/** The Sunday that ends the week beginning weekStart. */
function weekEnd(weekStart: Date): Date {
  return addDays(weekStart, 6);
}

/** "Oct 12 - 18": the week as its slot and copied text name it. */
export function formatWeek(weekStart: Date, now: Date): string {
  return formatDateRange(weekStart, weekEnd(weekStart), { now });
}

/**
 * Whether a week has anything to sum up: something written or a habit done.
 * A habit missed every day alone isn't worth a recap.
 */
function hasRecapContent(days: readonly EntryDay[], lanes: readonly HabitLane[]): boolean {
  return days.some((day) => day.entries.length > 0) || lanes.some((lane) => lane.doneCount > 0);
}

/** Whether a week's slot offers a recap: once its Sunday has come, and only if it has content. */
export function canRecap(
  weekStart: Date,
  today: Date,
  days: readonly EntryDay[],
  lanes: readonly HabitLane[],
): boolean {
  // ISO calendar dates have the same lexical and chronological order.
  if (localDayKey(weekEnd(weekStart)) > localDayKey(today)) return false;
  return hasRecapContent(days, lanes);
}

/** Each week's newest recap, keyed by its `weekStart`. */
export function newestByWeek(recaps: readonly Recap[]): Map<DayKey, Recap> {
  const byWeek = new Map<DayKey, Recap>();
  for (const recap of recaps) {
    const shown = byWeek.get(recap.weekStart);
    if (!shown || recap.generatedAt > shown.generatedAt) byWeek.set(recap.weekStart, recap);
  }
  return byWeek;
}

const INDENT = "  ";

const TASK_MARK: Record<TaskStatus, string> = {
  incomplete: "[ ]",
  complete: "[x]",
  cancelled: "[-]",
};

function entryLine(entry: EntryNode): string {
  switch (entry.kind) {
    case "task":
      return `${TASK_MARK[entry.status]} ${entry.text}`;
    case "mood":
      return `Mood: ${entry.text}`;
    case "note":
      return entry.text;
    default:
      return absurd(entry);
  }
}

/** "Run: done 4 of 7 days"; an archived habit shows only days done, so it has no "of". */
function habitLine({ habit, doneCount, dueCount }: HabitLane): string {
  const unit = (count: number) => (count === 1 ? "day" : "days");
  if (habit.archived) return `${habit.name}: done ${doneCount} ${unit(doneCount)}`;
  return `${habit.name}: done ${doneCount} of ${dueCount} ${unit(dueCount)}`;
}

/**
 * A week as the outline the ai service reads: a heading per day written in,
 * then its trees as a nested Markdown list, tasks marked with their status and
 * moods labelled, then a Habits heading with how often each habit was done,
 * as the service's prompt describes. Days with nothing written are left out;
 * a week with nothing to recap is "".
 */
export function weekOutline(days: readonly EntryDay[], lanes: readonly HabitLane[]): string {
  if (!hasRecapContent(days, lanes)) return "";
  const lines: string[] = [];
  const addEntry = (entry: EntryNode, depth: number) => {
    const indent = INDENT.repeat(depth);
    const [first = "", ...rest] = entryLine(entry).split("\n");
    lines.push(`${indent}- ${first}`.trimEnd());
    for (const line of rest) lines.push(`${indent}${INDENT}${line}`.trimEnd());
    for (const child of entry.children) addEntry(child, depth + 1);
  };
  for (const day of days) {
    if (day.entries.length === 0) continue;
    if (lines.length > 0) lines.push("");
    // A fixed locale: the model reads English, whatever the reader's language.
    const heading = day.date.toLocaleDateString("en-US", {
      weekday: "long",
      month: "long",
      day: "numeric",
    });
    lines.push(`## ${heading}`);
    for (const entry of day.entries) addEntry(entry, 0);
  }
  if (lanes.length > 0) {
    if (lines.length > 0) lines.push("");
    lines.push("## Habits");
    for (const lane of lanes) lines.push(`- ${habitLine(lane)}`);
  }
  return lines.join("\n");
}

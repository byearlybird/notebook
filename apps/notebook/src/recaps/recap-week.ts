import { absurd, addDays, formatDateRange, localDayKey, plural } from "@studio/utils";
import type { DayKey } from "@studio/utils";
import type { EntryDay, EntryNode } from "../entries/entry-model";
import type { TaskStatus } from "../entries/entry-schema";
import type { HabitLane } from "../habits/habit-lanes";
import type { Recap } from "./recap-schema";

function weekEnd(weekStart: Date): Date {
  return addDays(weekStart, 6);
}

export function formatWeek(weekStart: Date, now: Date): string {
  return formatDateRange(weekStart, weekEnd(weekStart), { now });
}

function hasRecapContent(days: readonly EntryDay[], lanes: readonly HabitLane[]): boolean {
  return days.some((day) => day.entries.length > 0) || lanes.length > 0;
}

export function canRecap(
  weekStart: Date,
  today: Date,
  days: readonly EntryDay[],
  lanes: readonly HabitLane[],
): boolean {
  if (localDayKey(weekEnd(weekStart)) > localDayKey(today)) return false;
  return hasRecapContent(days, lanes);
}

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
};

function entryLine(entry: EntryNode): string {
  switch (entry.kind) {
    case "task":
      return `${TASK_MARK[entry.status]} ${entry.text}`;
    case "note":
      return entry.text;
    default:
      return absurd(entry);
  }
}

function habitLine({ habit, doneCount }: HabitLane): string {
  return `${habit.name}: done ${plural(doneCount, "day")}`;
}

/** The ai service's prompt (apps/ai) describes this format; change one with the other. */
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

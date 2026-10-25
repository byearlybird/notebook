import { absurd, addDays, formatDateRange, localDayKey } from "@studio/utils";
import type { DayKey } from "@studio/utils";
import type { EntryDay, EntryNode } from "../entries/entry-model";
import type { TaskStatus } from "../entries/entry-schema";
import type { Recap } from "./recap-schema";

/** The Sunday that ends the week beginning weekStart. */
function weekEnd(weekStart: Date): Date {
  return addDays(weekStart, 6);
}

/** "Oct 12 - 18": the week as its slot and copied text name it. */
export function formatWeek(weekStart: Date, now: Date): string {
  return formatDateRange(weekStart, weekEnd(weekStart), { now });
}

/**
 * Whether a week's slot offers a recap: once its Sunday has come, and only if
 * something was written that week, since an empty week has nothing to sum up.
 */
export function canRecap(weekStart: Date, today: Date, days: EntryDay[]): boolean {
  // ISO calendar dates have the same lexical and chronological order.
  if (localDayKey(weekEnd(weekStart)) > localDayKey(today)) return false;
  return days.some((day) => day.entries.length > 0);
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

/**
 * A week's entries as the outline the ai service reads: a heading per day
 * written in, then its trees as a nested Markdown list, tasks marked with
 * their status and moods labelled, as the service's prompt describes. Days
 * with nothing written are left out; a week with nothing written is "".
 */
export function weekOutline(days: readonly EntryDay[]): string {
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
  return lines.join("\n");
}

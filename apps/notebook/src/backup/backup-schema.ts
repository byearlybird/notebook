import {
  absurd,
  Err,
  isRecord,
  Ok,
  parseArray,
  parseNullable,
  parseDayKey,
  parseID,
  parseOneOf,
  parseString,
} from "@studio/utils";
import type { ParseError, Result } from "@studio/utils";
import { ENTRY_KINDS, TASK_STATUSES } from "../entries/entry-schema";
import type { Entry } from "../entries/entry-schema";
import { HABIT_ICONS } from "../habits/habit-schema";
import type { Habit, HabitCompletion } from "../habits/habit-schema";
import type { Recap } from "../recaps/recap-schema";

/** Raise for any change an older app couldn't read. */
const BACKUP_VERSION = 1;

export type NotebookBackup = {
  readonly format: "notebook";
  readonly version: typeof BACKUP_VERSION;
  readonly entries: readonly Entry[];
  readonly habits: readonly Habit[];
  readonly habitCompletions: readonly HabitCompletion[];
  readonly recaps: readonly Recap[];
};

function parseBoolean(value: unknown, label: string): Result<boolean, ParseError> {
  return typeof value === "boolean" ? Ok(value) : Err({ kind: "invalid", label });
}

function parseEntry(value: unknown): Result<Entry, ParseError> {
  if (!isRecord(value)) return Err({ kind: "invalid", label: "entry" });
  const id = parseID(value.id, "entry ID");
  if (!id.ok) return id;
  const createdAt = parseString(value.createdAt, "entry creation time");
  if (!createdAt.ok) return createdAt;
  const date = parseDayKey(value.date, "entry date");
  if (!date.ok) return date;
  const sortKey = parseString(value.sortKey, "entry sort key");
  if (!sortKey.ok) return sortKey;
  const parentId = parseNullable(value.parentId, (id) => parseID(id, "entry ID"));
  if (!parentId.ok) return parentId;
  const collapsed = parseBoolean(value.collapsed, "entry fold");
  if (!collapsed.ok) return collapsed;
  const pinned = parseBoolean(value.pinned, "entry pin");
  if (!pinned.ok) return pinned;
  const text = parseString(value.text, "entry text");
  if (!text.ok) return text;
  const kind = parseOneOf(ENTRY_KINDS, value.kind, "entry kind");
  if (!kind.ok) return kind;

  const fields = {
    id: id.value,
    createdAt: createdAt.value,
    date: date.value,
    sortKey: sortKey.value,
    parentId: parentId.value,
    pinned: pinned.value,
    collapsed: collapsed.value,
    text: text.value,
  };
  switch (kind.value) {
    case "task": {
      const status = parseOneOf(TASK_STATUSES, value.status, "task status");
      if (!status.ok) return status;
      return Ok({ ...fields, kind: "task", status: status.value });
    }
    case "note":
      if (value.status !== null) return Err({ kind: "invalid", label: "note status" });
      return Ok({ ...fields, kind: "note", status: null });
    default:
      return absurd(kind.value);
  }
}

function parseHabit(value: unknown): Result<Habit, ParseError> {
  if (!isRecord(value)) return Err({ kind: "invalid", label: "habit" });
  const id = parseID(value.id, "habit ID");
  if (!id.ok) return id;
  const name = parseString(value.name, "habit name");
  if (!name.ok) return name;
  const icon = parseOneOf(HABIT_ICONS, value.icon, "habit icon");
  if (!icon.ok) return icon;
  const createdAt = parseString(value.createdAt, "habit creation time");
  if (!createdAt.ok) return createdAt;
  return Ok({ id: id.value, name: name.value, icon: icon.value, createdAt: createdAt.value });
}

function parseHabitCompletion(value: unknown): Result<HabitCompletion, ParseError> {
  if (!isRecord(value)) return Err({ kind: "invalid", label: "habit completion" });
  const id = parseString(value.id, "habit completion ID");
  if (!id.ok) return id;
  const habitId = parseID(value.habitId, "habit ID");
  if (!habitId.ok) return habitId;
  const date = parseDayKey(value.date, "habit completion date");
  if (!date.ok) return date;
  return Ok({ id: id.value, habitId: habitId.value, date: date.value });
}

export type SkippedRecord = {
  readonly collection: "entries" | "habits" | "habitCompletions" | "recaps";
  readonly id: unknown;
  readonly error: ParseError;
};

function keepParsed<T>(
  rows: readonly unknown[],
  parse: (value: unknown) => Result<T, ParseError>,
  collection: SkippedRecord["collection"],
): { kept: T[]; skipped: SkippedRecord[] } {
  const kept: T[] = [];
  const skipped: SkippedRecord[] = [];
  for (const row of rows) {
    const parsed = parse(row);
    if (parsed.ok) kept.push(parsed.value);
    else skipped.push({ collection, id: isRecord(row) ? row.id : undefined, error: parsed.error });
  }
  return { kept, skipped };
}

/** Each row is parsed as a restore will read it, so no backup is one its own restore refuses. */
export function backupFromStored(rows: {
  entries: readonly unknown[];
  habits: readonly unknown[];
  habitCompletions: readonly unknown[];
  recaps: readonly unknown[];
}): { backup: NotebookBackup; skipped: SkippedRecord[] } {
  const entries = keepParsed(rows.entries, parseEntry, "entries");
  const habits = keepParsed(rows.habits, parseHabit, "habits");
  const habitCompletions = keepParsed(
    rows.habitCompletions,
    parseHabitCompletion,
    "habitCompletions",
  );
  const recaps = keepParsed(rows.recaps, parseRecap, "recaps");
  return {
    backup: {
      format: "notebook",
      version: BACKUP_VERSION,
      entries: entries.kept,
      habits: habits.kept,
      habitCompletions: habitCompletions.kept,
      recaps: recaps.kept,
    },
    skipped: [
      ...entries.skipped,
      ...habits.skipped,
      ...habitCompletions.skipped,
      ...recaps.skipped,
    ],
  };
}

function parseRecap(value: unknown): Result<Recap, ParseError> {
  if (!isRecord(value)) return Err({ kind: "invalid", label: "recap" });
  const id = parseID(value.id, "recap ID");
  if (!id.ok) return id;
  const weekStart = parseDayKey(value.weekStart, "recap week");
  if (!weekStart.ok) return weekStart;
  const summary = parseString(value.summary, "recap summary");
  if (!summary.ok) return summary;
  const generatedAt = parseString(value.generatedAt, "recap generation time");
  if (!generatedAt.ok) return generatedAt;
  const collapsed = parseBoolean(value.collapsed, "recap fold");
  if (!collapsed.ok) return collapsed;
  return Ok({
    id: id.value,
    weekStart: weekStart.value,
    summary: summary.value,
    generatedAt: generatedAt.value,
    collapsed: collapsed.value,
  });
}

export function parseNotebookBackup(value: unknown): Result<NotebookBackup, ParseError> {
  if (!isRecord(value) || value.format !== "notebook") {
    return Err({ kind: "invalid", label: "notebook backup" });
  }
  if (value.version !== BACKUP_VERSION)
    return Err({ kind: "invalid", label: "notebook backup version" });
  const entries = parseArray(value.entries, parseEntry, "entries");
  if (!entries.ok) return entries;
  const habits = parseArray(value.habits, parseHabit, "habits");
  if (!habits.ok) return habits;
  const habitCompletions = parseArray(
    value.habitCompletions,
    parseHabitCompletion,
    "habit completions",
  );
  if (!habitCompletions.ok) return habitCompletions;
  const recaps = parseArray(value.recaps, parseRecap, "recaps");
  if (!recaps.ok) return recaps;
  return Ok({
    format: "notebook",
    version: BACKUP_VERSION,
    entries: entries.value,
    habits: habits.value,
    habitCompletions: habitCompletions.value,
    recaps: recaps.value,
  });
}

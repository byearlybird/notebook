import {
  absurd,
  Err,
  isRecord,
  Ok,
  parseArray,
  parseNullable,
  parseOneOf,
  parseString,
  type ParseError,
  type Result,
} from "@studio/utils";
import {
  parseEntryID,
  type Entry,
  type EntryKind,
  type EntryPeriod,
  type TaskStatus,
} from "../entries/entry-schema.ts";
import {
  HABIT_ICONS,
  parseHabitID,
  type Habit,
  type HabitCompletion,
} from "../habits/habit-schema.ts";

/**
 * Everything in a notebook, as the JSON file settings exports and imports.
 * Records keep their stored shape, so a file reads back exactly as it was
 * written. Raise `version` for any change an older app couldn't read.
 */
export type NotebookBackup = {
  readonly format: "notebook";
  readonly version: 1;
  readonly entries: readonly Entry[];
  readonly habits: readonly Habit[];
  readonly habitCompletions: readonly HabitCompletion[];
};

const ENTRY_KINDS = ["note", "task", "mood"] as const satisfies readonly EntryKind[];
const ENTRY_PERIODS = ["day", "week"] as const satisfies readonly EntryPeriod[];
const TASK_STATUSES = ["incomplete", "complete"] as const satisfies readonly TaskStatus[];

function parseBoolean(value: unknown, label: string): Result<boolean, ParseError> {
  return typeof value === "boolean" ? Ok(value) : Err({ kind: "invalid", label });
}

/** A `localDayKey`. Views find rows by their day, so a malformed one would never show. */
function parseDayKey(value: unknown, label: string): Result<string, ParseError> {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? Ok(value)
    : Err({ kind: "invalid", label });
}

function parseEntry(value: unknown): Result<Entry, ParseError> {
  if (!isRecord(value)) return Err({ kind: "invalid", label: "entry" });
  const id = parseEntryID(value.id);
  if (!id.ok) return id;
  const createdAt = parseString(value.createdAt, "entry creation time");
  if (!createdAt.ok) return createdAt;
  const date = parseDayKey(value.date, "entry date");
  if (!date.ok) return date;
  const period = parseOneOf(ENTRY_PERIODS, value.period, "entry period");
  if (!period.ok) return period;
  const sortKey = parseString(value.sortKey, "entry sort key");
  if (!sortKey.ok) return sortKey;
  const parentId = parseNullable(value.parentId, parseEntryID);
  if (!parentId.ok) return parentId;
  const collapsed = parseBoolean(value.collapsed, "entry fold");
  if (!collapsed.ok) return collapsed;
  const text = parseString(value.text, "entry text");
  if (!text.ok) return text;
  const kind = parseOneOf(ENTRY_KINDS, value.kind, "entry kind");
  if (!kind.ok) return kind;

  const fields = {
    id: id.value,
    createdAt: createdAt.value,
    date: date.value,
    period: period.value,
    sortKey: sortKey.value,
    parentId: parentId.value,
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
    case "mood":
      if (value.status !== null) return Err({ kind: "invalid", label: `${kind.value} status` });
      return Ok({ ...fields, kind: kind.value, status: null });
    default:
      return absurd(kind.value);
  }
}

function parseHabit(value: unknown): Result<Habit, ParseError> {
  if (!isRecord(value)) return Err({ kind: "invalid", label: "habit" });
  const id = parseHabitID(value.id);
  if (!id.ok) return id;
  const name = parseString(value.name, "habit name");
  if (!name.ok) return name;
  const icon = parseOneOf(HABIT_ICONS, value.icon, "habit icon");
  if (!icon.ok) return icon;
  const createdAt = parseString(value.createdAt, "habit creation time");
  if (!createdAt.ok) return createdAt;
  const createdOn = parseDayKey(value.createdOn, "habit start day");
  if (!createdOn.ok) return createdOn;
  const archived = parseBoolean(value.archived, "habit archived flag");
  if (!archived.ok) return archived;
  return Ok({
    id: id.value,
    name: name.value,
    icon: icon.value,
    createdAt: createdAt.value,
    createdOn: createdOn.value,
    archived: archived.value,
  });
}

function parseHabitCompletion(value: unknown): Result<HabitCompletion, ParseError> {
  if (!isRecord(value)) return Err({ kind: "invalid", label: "habit completion" });
  const id = parseString(value.id, "habit completion ID");
  if (!id.ok) return id;
  const habitId = parseHabitID(value.habitId);
  if (!habitId.ok) return habitId;
  const date = parseDayKey(value.date, "habit completion date");
  if (!date.ok) return date;
  return Ok({ id: id.value, habitId: habitId.value, date: date.value });
}

/** A file's parsed JSON as a backup. A file with any malformed record is refused whole. */
export function parseNotebookBackup(value: unknown): Result<NotebookBackup, ParseError> {
  if (!isRecord(value) || value.format !== "notebook") {
    return Err({ kind: "invalid", label: "notebook export" });
  }
  if (value.version !== 1) return Err({ kind: "invalid", label: "notebook export version" });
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
  return Ok({
    format: "notebook",
    version: 1,
    entries: entries.value,
    habits: habits.value,
    habitCompletions: habitCompletions.value,
  });
}

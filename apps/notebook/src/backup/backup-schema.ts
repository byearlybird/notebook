import {
  absurd,
  Err,
  isRecord,
  Ok,
  parseArray,
  parseNullable,
  parseDayKey,
  parseOneOf,
  parseString,
} from "@studio/utils";
import type { ParseError, Result } from "@studio/utils";
import { ENTRY_KINDS, parseEntryID, TASK_STATUSES } from "../entries/entry-schema";
import type { Entry } from "../entries/entry-schema";
import { withContent } from "../entries/entry-model";
import { pinnedWeekPlacements } from "./pin-week-entries";
import { HABIT_ARCHIVE_REASONS, HABIT_ICONS, parseHabitID } from "../habits/habit-schema";
import type { Habit, HabitCompletion } from "../habits/habit-schema";
import { parseRecapID } from "../recaps/recap-schema";
import type { Recap } from "../recaps/recap-schema";

/**
 * Everything in a notebook, as the JSON file settings exports and imports.
 * Records keep their stored shape, so a file reads back exactly as it was
 * written. Raise `version` for any change an older app couldn't read: 2 added
 * pins and dropped week entries, which a version 1 file's are read as; 3 added
 * recaps, which an older file has none of.
 */
export type NotebookBackup = {
  readonly format: "notebook";
  readonly version: 3;
  readonly entries: readonly Entry[];
  readonly habits: readonly Habit[];
  readonly habitCompletions: readonly HabitCompletion[];
  readonly recaps: readonly Recap[];
};

/** Where a version 1 file filed an entry, before pins replaced weeks. */
const ENTRY_PERIODS = ["day", "week"] as const;

/** An entry as a file holds it: a version 1 file's keeps its `period`. */
type StoredEntry = Entry & { readonly period?: (typeof ENTRY_PERIODS)[number] };

/** The kinds a file's entry can have: moods, which earlier versions kept, read as notes. */
const FILE_ENTRY_KINDS = [...ENTRY_KINDS, "mood"] as const;

function parseBoolean(value: unknown, label: string): Result<boolean, ParseError> {
  return typeof value === "boolean" ? Ok(value) : Err({ kind: "invalid", label });
}

/** An entry from a file, in its stored shape: a version 1 file's keeps its `period`. */
function parseEntry(value: unknown, version: 1 | 2 | 3): Result<StoredEntry, ParseError> {
  if (!isRecord(value)) return Err({ kind: "invalid", label: "entry" });
  const id = parseEntryID(value.id);
  if (!id.ok) return id;
  const createdAt = parseString(value.createdAt, "entry creation time");
  if (!createdAt.ok) return createdAt;
  const date = parseDayKey(value.date, "entry date");
  if (!date.ok) return date;
  const sortKey = parseString(value.sortKey, "entry sort key");
  if (!sortKey.ok) return sortKey;
  const parentId = parseNullable(value.parentId, parseEntryID);
  if (!parentId.ok) return parentId;
  const collapsed = parseBoolean(value.collapsed, "entry fold");
  if (!collapsed.ok) return collapsed;
  const filing = parseFiling(value, version);
  if (!filing.ok) return filing;
  const text = parseString(value.text, "entry text");
  if (!text.ok) return text;
  const kind = parseOneOf(FILE_ENTRY_KINDS, value.kind, "entry kind");
  if (!kind.ok) return kind;

  const fields = {
    id: id.value,
    createdAt: createdAt.value,
    date: date.value,
    sortKey: sortKey.value,
    parentId: parentId.value,
    ...filing.value,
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
      return Ok({ ...fields, kind: "note", status: null });
    default:
      return absurd(kind.value);
  }
}

/** An entry's pin, or a version 1 entry's period, from before pins. */
function parseFiling(
  value: Record<string, unknown>,
  version: 1 | 2 | 3,
): Result<Pick<StoredEntry, "pinned" | "period">, ParseError> {
  if (version !== 1) {
    const pinned = parseBoolean(value.pinned, "entry pin");
    return pinned.ok ? Ok({ pinned: pinned.value }) : pinned;
  }
  const period = parseOneOf(ENTRY_PERIODS, value.period, "entry period");
  return period.ok ? Ok({ pinned: false, period: period.value }) : period;
}

/**
 * A file's entries as they're kept now: week entries pinned, and each copied
 * field by field, which leaves `period` behind.
 */
function withWeekEntriesPinned(rows: StoredEntry[]): Entry[] {
  const placements = pinnedWeekPlacements(rows.filter((row) => row.period === "week"));
  return rows.map((row) => withContent({ ...row, ...placements.get(row.id) }, row));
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
  // Absent from backups made before habits could be built.
  const builtOn =
    value.builtOn === undefined ? undefined : parseDayKey(value.builtOn, "habit built day");
  if (builtOn && !builtOn.ok) return builtOn;
  const archivedAs =
    value.archivedAs === undefined
      ? undefined
      : parseOneOf(HABIT_ARCHIVE_REASONS, value.archivedAs, "habit archive reason");
  if (archivedAs && !archivedAs.ok) return archivedAs;
  return Ok({
    id: id.value,
    name: name.value,
    icon: icon.value,
    createdAt: createdAt.value,
    createdOn: createdOn.value,
    archived: archived.value,
    ...(builtOn ? { builtOn: builtOn.value } : {}),
    ...(archivedAs ? { archivedAs: archivedAs.value } : {}),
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

/** A stored record an export left out, and why it didn't parse. */
export type SkippedRecord = {
  readonly collection: "entries" | "habits" | "habitCompletions" | "recaps";
  readonly id: unknown;
  readonly error: ParseError;
};

/** The rows that parse, and a note of each that doesn't. */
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

/**
 * A backup of the stored rows, each parsed as an import will read it, so an
 * export never writes a file its own import refuses. A row that doesn't parse,
 * such as an entry stored without a valid kind, is left out and listed rather
 * than failing the whole export: one bad record shouldn't stop the rest being
 * saved.
 */
export function backupFromStored(rows: {
  entries: readonly unknown[];
  habits: readonly unknown[];
  habitCompletions: readonly unknown[];
  recaps: readonly unknown[];
}): { backup: NotebookBackup; skipped: SkippedRecord[] } {
  const entries = keepParsed(rows.entries, (row) => parseEntry(row, 3), "entries");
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
      version: 3,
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
  const id = parseRecapID(value.id);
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

/** A file's parsed JSON as a backup. A file with any malformed record is refused whole. */
export function parseNotebookBackup(value: unknown): Result<NotebookBackup, ParseError> {
  if (!isRecord(value) || value.format !== "notebook") {
    return Err({ kind: "invalid", label: "notebook export" });
  }
  const version = value.version;
  if (version !== 1 && version !== 2 && version !== 3) {
    return Err({ kind: "invalid", label: "notebook export version" });
  }
  const entries = parseArray(value.entries, (entry) => parseEntry(entry, version), "entries");
  if (!entries.ok) return entries;
  const habits = parseArray(value.habits, parseHabit, "habits");
  if (!habits.ok) return habits;
  const habitCompletions = parseArray(
    value.habitCompletions,
    parseHabitCompletion,
    "habit completions",
  );
  if (!habitCompletions.ok) return habitCompletions;
  const recaps = version === 3 ? parseArray(value.recaps, parseRecap, "recaps") : Ok([]);
  if (!recaps.ok) return recaps;
  return Ok({
    format: "notebook",
    version: 3,
    entries: withWeekEntriesPinned(entries.value),
    habits: habits.value,
    habitCompletions: habitCompletions.value,
    recaps: recaps.value,
  });
}

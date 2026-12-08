import { orThrow } from "@studio/utils";
import type { ParseError, Result } from "@studio/utils";
import { COLLECTIONS, insert, rows } from "../records";
import type { CollectionName, NotebookRead, NotebookTx } from "../records";
import { parseEntryID } from "../entries/entry-schema";
import { groupByName, mergeHabits } from "../habits/habit-actions";
import { mergedTargets, readAllHabitRows, readHabits } from "../habits/habit-queries";
import { habitNameKey, parseHabitID } from "../habits/habit-schema";
import type { Habit, HabitID } from "../habits/habit-schema";
import { parseRecapID } from "../recaps/recap-schema";
import { backupFromStored } from "./backup-schema";
import type { NotebookBackup, SkippedRecord } from "./backup-schema";

/** How many records an import added; records already in the notebook aren't counted. */
export type ImportCounts = {
  readonly entries: number;
  readonly habits: number;
  readonly habitCompletions: number;
  readonly recaps: number;
};

/**
 * Every entry, habit, completion and recap, read from one consistent snapshot, and
 * any stored record left out because a file couldn't hold it.
 */
export function exportNotebook(tx: NotebookRead): {
  backup: NotebookBackup;
  skipped: SkippedRecord[];
} {
  // Without the habits merged into others, their days on the habits they became
  const { habits, completions } = readAllHabitRows(tx);
  return backupFromStored({
    entries: rows(tx, "entries"),
    habits,
    habitCompletions: completions,
    recaps: rows(tx, "recaps"),
  });
}

/**
 * The ID an import adds a record under. StarlingDB refuses an ID that was ever
 * deleted, and a deleted record reads the same as one never stored, so an
 * import can't add a record under its own ID without failing on anything
 * deleted here since the export. Deriving the new ID from the old one, rather
 * than drawing a random one, lets an import find what an earlier import of the
 * same file added.
 */
const importID = (id: string): string => `${id}~imported`;

/** How many of records `add` added. */
function countAdded<R>(records: readonly R[], add: (record: R) => boolean): number {
  let added = 0;
  for (const record of records) if (add(record)) added += 1;
  return added;
}

/**
 * Where a record from a file is here: under its own ID when that is live,
 * else under its import ID. Placing a parent or a habit this way finds it
 * whether this import added it, will add it, or it was here already.
 */
function placedID<ID extends string>(
  tx: NotebookRead,
  collection: CollectionName,
  id: ID,
  parseID: (value: unknown) => Result<ID, ParseError>,
): ID {
  if (tx.state(collection, id).kind === "live") return id;
  return orThrow(parseID(importID(id)), `Imported ${collection} ID`);
}

/** Whether an ID has never held a record, so an import can add one under it. */
function isUnused(tx: NotebookRead, collection: CollectionName, id: string): boolean {
  return tx.state(collection, id).kind === "absent";
}

/**
 * Adds a backup's records to the notebook. A record already here, under its
 * own ID or the one an import gives it, is left as it is, since this device's
 * copy may hold newer edits: importing a file twice, or a notebook's own
 * export, adds nothing. A record deleted after an earlier import of the same
 * file stays deleted, since its import ID can't be used again. A habit named
 * like one here is that habit: the file's days join it, as the merge on open
 * would join two habits synced in under one name.
 *
 * A mutator, so it is one transaction: an import that fails adds nothing.
 */
export function importNotebook(tx: NotebookTx, backup: NotebookBackup): ImportCounts {
  const entries = countAdded(backup.entries, (entry) => {
    const id = placedID(tx, "entries", entry.id, parseEntryID);
    if (!isUnused(tx, "entries", id)) return false;
    const parentId =
      entry.parentId === null ? null : placedID(tx, "entries", entry.parentId, parseEntryID);
    insert(tx, "entries", { ...entry, id, parentId });
    return true;
  });
  // A file from before a name was one habit can hold several under one name;
  // they fold into one first, as the merge on open folds them here.
  const fileHabits: Habit[] = [];
  const foldedInto = new Map<HabitID, HabitID>();
  for (const group of groupByName(backup.habits)) {
    const merged = mergeHabits(group);
    fileHabits.push(merged);
    for (const habit of group) foldedInto.set(habit.id, merged.id);
  }
  // The habit here each of the file's habits is, by the file's ID, for its completions.
  const habitHere = new Map<HabitID, HabitID>();
  // Read once: the file's habits have a name each by now, so none added changes these for another.
  const mergedHere = mergedTargets(rows(tx, "habits"));
  const habitsHere = readHabits(tx);
  const habits = countAdded(fileHabits, (habit) => {
    const id = placedID(tx, "habits", habit.id, parseHabitID);
    if (tx.state("habits", id).kind === "live") {
      // Merged here since the file was made, it is the habit it became
      habitHere.set(habit.id, mergedHere.get(id) ?? id);
      return false;
    }
    // A name is one habit, so one named alike here takes the file's days and
    // is left as it is otherwise, like any record already here.
    const key = habitNameKey(habit.name);
    const named = habitsHere.find((here) => habitNameKey(here.name) === key);
    if (named) {
      habitHere.set(habit.id, named.id);
      return false;
    }
    if (!isUnused(tx, "habits", id)) return false;
    insert(tx, "habits", { ...habit, id });
    habitHere.set(habit.id, id);
    return true;
  });
  // The days each habit here was done, read once and added to, where a read per completion
  // would walk every completion each time.
  const dayOf = (habitId: HabitID, date: string) => `${habitId} ${date}`;
  const doneDays = new Set(
    rows(tx, "habitCompletions").map((done) => dayOf(done.habitId, done.date)),
  );
  // Completions have no ID parser, and always land under their import ID.
  const habitCompletions = countAdded(backup.habitCompletions, (completion) => {
    if (tx.state("habitCompletions", completion.id).kind === "live") return false;
    const id = importID(completion.id);
    if (!isUnused(tx, "habitCompletions", id)) return false;
    const fileHabitId = foldedInto.get(completion.habitId) ?? completion.habitId;
    const habitId = habitHere.get(fileHabitId) ?? placedID(tx, "habits", fileHabitId, parseHabitID);
    // A day the habit here was done already adds nothing, as a second check-in would show nothing.
    const day = dayOf(habitId, completion.date);
    if (doneDays.has(day)) return false;
    insert(tx, "habitCompletions", { id, habitId, date: completion.date });
    doneDays.add(day);
    return true;
  });
  // A week recapped both here and in the file keeps both, and the newer shows.
  const recaps = countAdded(backup.recaps, (recap) => {
    const id = placedID(tx, "recaps", recap.id, parseRecapID);
    if (!isUnused(tx, "recaps", id)) return false;
    insert(tx, "recaps", { ...recap, id });
    return true;
  });

  return { entries, habits, habitCompletions, recaps };
}

/**
 * Deletes every record in the notebook as ordinary deletes, so they sync to
 * the account's other devices. The account and its passphrase are untouched.
 * A mutator, so it is one transaction: a failure deletes nothing.
 */
export function deleteAllData(tx: NotebookTx): void {
  for (const collection of COLLECTIONS) {
    for (const { id } of tx.query(collection)) tx.delete(collection, id);
  }
}

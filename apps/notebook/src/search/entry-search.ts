import type { ReadTransaction } from "@byearlybird/starling-client";
import type { collections } from "../db";
import {
  compareEntries,
  compareStrings,
  nestEntries,
  topLevelEntries,
} from "../entries/entry-model";
import type { EntryNode } from "../entries/entry-model";
import { compareRoots } from "../entries/entry-queries";
import type { Entry } from "../entries/entry-schema";

/** An entry with text, and the text of the entry it sits under, if any, to say what it belongs to. */
export type SearchableEntry = { entry: Entry; parentText: string | null };

/**
 * Every entry with text, newest day first, each day in the order it shows.
 * Search reads them all once and filters here as the search is typed: a
 * notebook's worth is small enough, as for the Tasks tab, and JavaScript folds
 * case in every script where SQLite folds only ASCII.
 */
export async function readSearchableEntries(
  tx: ReadTransaction<typeof collections>,
): Promise<SearchableEntry[]> {
  const rows = (await tx.query("entries")).sort(compareEntries);
  const searchable: SearchableEntry[] = [];
  const visit = (node: EntryNode, parentText: string | null) => {
    const { children, ...entry } = node;
    if (entry.text.trim() !== "") searchable.push({ entry, parentText });
    for (const child of children) visit(child, entry.text || null);
  };
  for (const root of nestEntries(rows, topLevelEntries(rows).toSorted(compareRoots))) {
    visit(root, null);
  }
  // toSorted is stable, so a day's entries keep the order they were visited in.
  return searchable.toSorted((left, right) => compareStrings(right.entry.date, left.entry.date));
}

/** A search as it is compared: trimmed, in lower case. Empty for a search of only spaces. */
export function searchNeedle(search: string): string {
  return search.trim().toLocaleLowerCase();
}

/**
 * Where needle first occurs in text, ignoring case, as offsets into text; null
 * where it doesn't. needle comes from `searchNeedle`.
 */
export function findMatch(text: string, needle: string): { start: number; end: number } | null {
  if (needle === "") return null;
  const start = text.toLocaleLowerCase().indexOf(needle);
  return start === -1 ? null : { start, end: start + needle.length };
}

/** The entries whose text holds the search, ignoring case, in the order given; none for an empty search. */
export function searchEntries(entries: SearchableEntry[], search: string): SearchableEntry[] {
  const needle = searchNeedle(search);
  return entries.filter(({ entry }) => findMatch(entry.text, needle) !== null);
}

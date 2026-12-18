import { rows } from "../records";
import type { NotebookRead } from "../records";
import {
  compareEntries,
  compareStrings,
  nestEntries,
  topLevelEntries,
} from "../entries/entry-model";
import type { EntryNode } from "../entries/entry-model";
import { compareRoots } from "../entries/entry-queries";
import type { Entry } from "../entries/entry-schema";

export type SearchableEntry = { entry: Entry; parentText: string | null };

/**
 * Search reads every entry once and filters here: a notebook's worth is small enough, and
 * JavaScript folds case in every script.
 */
export function readSearchableEntries(tx: NotebookRead): SearchableEntry[] {
  const entries = rows(tx, "entries").sort(compareEntries);
  const searchable: SearchableEntry[] = [];
  const visit = (node: EntryNode, parentText: string | null) => {
    const { children, ...entry } = node;
    if (entry.text.trim() !== "") searchable.push({ entry, parentText });
    for (const child of children) visit(child, entry.text || null);
  };
  for (const root of nestEntries(entries, topLevelEntries(entries).toSorted(compareRoots))) {
    visit(root, null);
  }
  return searchable.toSorted((left, right) => compareStrings(right.entry.date, left.entry.date));
}

export function searchNeedle(search: string): string {
  return search.trim().toLocaleLowerCase();
}

/** `needle` comes from `searchNeedle`. */
export function findMatch(text: string, needle: string): { start: number; end: number } | null {
  if (needle === "") return null;
  const start = text.toLocaleLowerCase().indexOf(needle);
  return start === -1 ? null : { start, end: start + needle.length };
}

export function searchEntries(entries: SearchableEntry[], search: string): SearchableEntry[] {
  const needle = searchNeedle(search);
  return entries.filter(({ entry }) => findMatch(entry.text, needle) !== null);
}

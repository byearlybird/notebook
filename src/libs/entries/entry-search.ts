import type { ReadTx } from "@byearlybird/starling-client/worker";
import { compareStrings } from "../../utils/compare-strings";
import { recordsIn } from "../collections";
import { compareEntries, nestEntries, topLevelEntries } from "./entry-model";
import type { EntryNode } from "./entry-model";
import { compareRoots } from "./entry-queries";
import type { Entry, EntryCollections } from "./entry-schema";

const { rows } = recordsIn<EntryCollections>();

export type SearchableEntry = { entry: Entry; parentText: string | null };

/**
 * Search reads every entry once and filters here: a notebook's worth is small enough, and
 * JavaScript folds case in every script.
 */
export function readSearchableEntries(tx: ReadTx<EntryCollections>): SearchableEntry[] {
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

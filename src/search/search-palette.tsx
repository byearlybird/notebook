import { useStore } from "@nanostores/react";
import { SearchPalette } from "@byearlybird/ui";
import { useDeferredValue, useMemo, useState } from "react";
import { useLastRead } from "../shared/use-last-read";
import { useToday } from "../shared/use-today";
import { formatCalendarDate, formatRelativeDay, localDayFromKey } from "../utils/date";
import type { DayKey } from "../utils/date";
import { findMatch, searchEntries, searchNeedle } from "../libs/entries/entry-search";
import type { SearchableEntry } from "../libs/entries/entry-search";
import { openHomeAt } from "../app/router";
import { $search, $searchOpen } from "./search-state";
import { useNotebookQuery } from "../use-notebook";
import { usePinnedEntries } from "../entries/use-pinned-entries";

const SHOWN_LIMIT = 50;

function dayLabel(dayKey: DayKey, today: Date): string {
  const date = localDayFromKey(dayKey);
  return formatRelativeDay(date, today) ?? formatCalendarDate(date, { now: today });
}

export function NotebookSearch() {
  const open = useStore($searchOpen);
  const today = useToday();
  const search = useStore($search);

  const [present, setPresent] = useState(false);
  const reading = open || present;
  const read = useNotebookQuery("searchableEntries", reading ? [] : null);
  const entries = useLastRead(read);
  const deferredSearch = useDeferredValue(search);
  const results = useMemo(
    () => (entries ? searchEntries(entries, deferredSearch) : []),
    [entries, deferredSearch],
  );
  const needle = searchNeedle(deferredSearch);
  const showingPinned = needle === "";
  const pinnedEntries = usePinnedEntries();
  const pinned = useMemo<SearchableEntry[]>(
    () => pinnedEntries?.map((entry) => ({ entry, parentText: null })) ?? [],
    [pinnedEntries],
  );
  const shown = useMemo(
    () => (showingPinned ? pinned : results.slice(0, SHOWN_LIMIT)),
    [showingPinned, pinned, results],
  );

  return (
    <SearchPalette<SearchableEntry>
      open={open}
      onOpenChange={(next) => $searchOpen.set(next)}
      onOpenChangeComplete={setPresent}
      label="Search entries"
      search={search}
      onSearchChange={(next) => $search.set(next)}
      items={shown}
      heading={showingPinned && pinned.length > 0 ? "Pinned" : undefined}
      itemKey={({ entry }) => entry.id}
      onChoose={({ entry }) => {
        $searchOpen.set(false);
        openHomeAt(entry.date);
      }}
      renderItem={({ entry, parentText }) => (
        <>
          <span className="min-w-0 flex-1">
            {parentText ? <span className="text-text-muted">{parentText} › </span> : null}
            {entry.text.trim() ? (
              <MarkedText text={entry.text} needle={needle} />
            ) : (
              <span className="text-text-muted">Empty entry</span>
            )}
          </span>
          <span className="shrink-0 self-start text-caption text-text-muted">
            {dayLabel(entry.date, today)}
          </span>
        </>
      )}
    >
      {showingPinned && pinnedEntries && pinned.length === 0 ? (
        <p className="px-4 py-6 text-center text-control text-text-muted">
          Pin an entry to keep it here
        </p>
      ) : null}
      {!showingPinned && entries && results.length === 0 ? (
        <p className="px-4 py-6 text-center text-control text-text-muted">No entries found</p>
      ) : null}
      {results.length > SHOWN_LIMIT ? (
        <p className="px-4 py-3 text-caption text-text-muted">
          Showing the first {SHOWN_LIMIT} of {results.length}. Continue typing to narrow results.
        </p>
      ) : null}
    </SearchPalette>
  );
}

function MarkedText({ text, needle }: { text: string; needle: string }) {
  const match = findMatch(text, needle);
  // Lowering a few characters, such as İ, changes their length, and the offsets with it.
  if (!match || text.toLocaleLowerCase().length !== text.length) return text;
  return (
    <>
      {text.slice(0, match.start)}
      <mark className="rounded-detail bg-accent-fill/25 text-inherit">
        {text.slice(match.start, match.end)}
      </mark>
      {text.slice(match.end)}
    </>
  );
}

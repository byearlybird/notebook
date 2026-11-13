import { useAtom, useLastRead, useLiveQuery } from "@studio/app";
import { SearchPalette } from "@studio/ui";
import { formatCalendarDate, formatRelativeDay, localDayFromKey } from "@studio/utils";
import type { DayKey } from "@studio/utils";
import { findMatch, readSearchableEntries, searchEntries, searchNeedle } from "./entry-search";
import type { SearchableEntry } from "./entry-search";
import { useDeferredValue, useEffect, useMemo, useState } from "react";
import { matchesShortcut } from "../editor/entry-keys";
import { openHomeAt } from "../app/router";
import { $search, $searchOpen, SEARCH_SHORTCUT } from "./search-state";
import { useNotebookSpace } from "../entries/use-notebook";
import { usePinnedEntries } from "../entries/use-pinned-entries";
import { useToday } from "../use-today";

/** Rows drawn at most; a search this broad is narrowed by typing more, not by scrolling. */
const SHOWN_LIMIT = 50;

function dayLabel(dayKey: DayKey, today: Date): string {
  const date = localDayFromKey(dayKey);
  return formatRelativeDay(date, today) ?? formatCalendarDate(date, { now: today });
}

/**
 * Search over the whole app: Cmd+K or Ctrl+K, the sidebar's Search, or the
 * phone's search button opens it. Empty, it lists the pinned entries; typed
 * into, it finds entries by their text as it is typed, newest day first, the
 * match marked. Choosing one opens its day in Home, where it is edited.
 */
export function NotebookSearch() {
  const open = useAtom($searchOpen);
  const today = useToday();
  const search = useAtom($search);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!matchesShortcut(event, SEARCH_SHORTCUT)) return;
      event.preventDefault();
      $searchOpen.set(!$searchOpen.get());
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Until the palette has finished closing, so its results stay while it fades.
  const [present, setPresent] = useState(false);
  const reading = open || present;
  // Read only while searching: a read that reads nothing waits on no collection.
  const read = useLiveQuery(
    useNotebookSpace(),
    (tx) => (reading ? readSearchableEntries(tx) : null),
    [reading],
  );
  // The last entries read stay while closed, so reopening with a search still there shows its
  // results at once rather than growing the palette as the fresh read lands mid-arrival.
  const entries = useLastRead(read ?? undefined);
  // Typing stays responsive while a long notebook is filtered.
  const deferredSearch = useDeferredValue(search);
  const results = useMemo(
    () => (entries ? searchEntries(entries, deferredSearch) : []),
    [entries, deferredSearch],
  );
  const needle = searchNeedle(deferredSearch);
  const showingPinned = needle === "";
  // An empty search finds nothing, so it lists the pinned entries instead: on a phone,
  // search is where they're kept, as the nav sidebar keeps them on a wide screen. Read as the
  // sidebar reads them, so both list the same entries in the same order, empty ones included.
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
          Showing the first {SHOWN_LIMIT} of {results.length}. Type more to narrow them.
        </p>
      ) : null}
    </SearchPalette>
  );
}

/** The text with its first match marked. */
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

import type { EntryNode } from "../entries/entry-model";
import { MonthCalendar } from "./month-calendar";
import { PinnedEntries } from "./pinned-entries";

/**
 * Home's sidebar on a wide screen: the month to jump around in, over the
 * pinned entries. A narrow screen opens each from the top bar.
 */
export function HomeSidebar({
  selectedDate,
  today,
  onSelectDate,
  pinnedNodes,
}: {
  selectedDate: Date;
  today: Date;
  onSelectDate: (date: Date) => void;
  pinnedNodes: EntryNode[];
}) {
  return (
    <aside
      aria-label="Calendar and pinned entries"
      className="h-full w-85 shrink-0 overflow-y-auto border-l border-border bg-surface px-5 pt-4 pb-6 max-lg:hidden"
    >
      <MonthCalendar selectedDate={selectedDate} today={today} onSelectDate={onSelectDate} />
      <div className="mt-5 border-t border-border pt-3">
        <PinnedEntries nodes={pinnedNodes} today={today} />
      </div>
    </aside>
  );
}

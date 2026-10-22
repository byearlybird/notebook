import type { EntryNode } from "./entries/entry-model.ts";
import { MonthCalendar } from "./month-calendar.tsx";
import { WeekEntries } from "./week-entries.tsx";

/**
 * Home's dates on a wide screen: the month to jump around in, over the
 * selected week's own entries. A narrow screen opens each from the top bar.
 */
export function HomeSidebar({
  selectedDate,
  today,
  onSelectDate,
  weekStart,
  weekNodes,
}: {
  selectedDate: Date;
  today: Date;
  onSelectDate: (date: Date) => void;
  weekStart: Date;
  weekNodes: EntryNode[];
}) {
  return (
    <aside
      aria-label="Calendar and week entries"
      className="h-full w-85 shrink-0 overflow-y-auto border-l border-border bg-surface px-5 pt-4 pb-6 max-lg:hidden"
    >
      <MonthCalendar selectedDate={selectedDate} today={today} onSelectDate={onSelectDate} />
      <div className="mt-5 border-t border-border pt-3">
        <WeekEntries weekStart={weekStart} nodes={weekNodes} today={today} />
      </div>
    </aside>
  );
}

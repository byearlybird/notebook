import type { EntryNode } from "@studio/notebook-core/entries/entry-model";
import { HomeModeSwitch } from "./home-mode-switch";
import type { HomeMode } from "./home-mode-switch";
import { MonthCalendar } from "./month-calendar";
import { PinnedEntries } from "./pinned-entries";

/**
 * Home's sidebar on a wide screen: the month to jump around in, over the
 * pinned entries. A narrow screen opens each from the top bar.
 */
export function HomeSidebar({
  selectedDate,
  mode,
  onModeChange,
  today,
  onSelectDate,
  pinnedNodes,
}: {
  selectedDate: Date;
  mode: HomeMode;
  onModeChange: (mode: HomeMode) => void;
  today: Date;
  onSelectDate: (date: Date) => void;
  pinnedNodes: EntryNode[];
}) {
  return (
    <aside
      aria-label="Calendar and pinned entries"
      className="h-full w-85 shrink-0 overflow-y-auto border-l border-border bg-surface px-5 pt-4 pb-6 max-lg:hidden"
    >
      <div className="mb-4">
        <HomeModeSwitch mode={mode} onChange={onModeChange} />
      </div>
      <MonthCalendar selectedDate={selectedDate} today={today} onSelectDate={onSelectDate} />
      <div className="mt-5 border-t border-border pt-3">
        <PinnedEntries nodes={pinnedNodes} today={today} />
      </div>
    </aside>
  );
}

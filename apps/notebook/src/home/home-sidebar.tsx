import type { EntryNode } from "@studio/notebook-core/entries/entry-model";
import { CalendarEvents } from "../calendar/calendar-events";
import { HomeModeSwitch } from "./home-mode-switch";
import type { HomeMode } from "./home-mode-switch";
import { MonthCalendar } from "./month-calendar";
import { PinnedEntries } from "./pinned-entries";

/**
 * Home's sidebar on a wide screen: the month to jump around in, the
 * calendar's events on the selected day, and the pinned entries. While the
 * weeks show, the month picks weeks and the day's events step aside. A narrow
 * screen opens the month and its events, and the pinned entries, from the top bar.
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
      <MonthCalendar
        selectedDate={selectedDate}
        today={today}
        unit={mode === "weeks" ? "week" : "day"}
        onSelectDate={onSelectDate}
      />
      {mode === "days" ? <CalendarEvents date={selectedDate} today={today} /> : null}
      <div className="mt-5 border-t border-border pt-3">
        <PinnedEntries nodes={pinnedNodes} today={today} />
      </div>
    </aside>
  );
}

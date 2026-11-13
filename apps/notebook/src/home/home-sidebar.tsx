import { CalendarEvents } from "../calendar/calendar-events";
import { HomeModeSwitch } from "./home-mode-switch";
import type { HomeMode } from "./home-mode-switch";
import { MonthCalendar } from "./month-calendar";

/**
 * Home's sidebar on a wide screen: the month to jump around in and the
 * calendar's events on the selected day. While the weeks show, the month picks
 * weeks and the day's events step aside. A narrow screen opens the month and
 * its events from the top bar.
 */
export function HomeSidebar({
  selectedDate,
  mode,
  onModeChange,
  today,
  onSelectDate,
}: {
  selectedDate: Date;
  mode: HomeMode;
  onModeChange: (mode: HomeMode) => void;
  today: Date;
  onSelectDate: (date: Date) => void;
}) {
  return (
    <aside
      aria-label="Calendar"
      className="h-full w-85 shrink-0 overflow-y-auto border-l border-border px-5 pt-4 pb-6 max-lg:hidden"
    >
      <div className="mb-4">
        <HomeModeSwitch mode={mode} onChange={onModeChange} className="flex w-full" />
      </div>
      <MonthCalendar
        selectedDate={selectedDate}
        today={today}
        unit={mode === "weeks" ? "week" : "day"}
        onSelectDate={onSelectDate}
      />
      {mode === "days" ? <CalendarEvents date={selectedDate} today={today} /> : null}
    </aside>
  );
}

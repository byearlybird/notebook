import { CalendarEvents } from "../calendar/calendar-events";
import { HomeModeSwitch } from "./home-mode-switch";
import type { HomeMode } from "./home-mode-switch";
import { MonthCalendar } from "../shared/month-calendar";

export function HomeSidebar({
  selectedDate,
  mode,
  onModeChange,
  today,
  onSelectDate,
  onAddEventNote,
}: {
  selectedDate: Date;
  mode: HomeMode;
  onModeChange: (mode: HomeMode) => void;
  today: Date;
  onSelectDate: (date: Date) => void;
  onAddEventNote: (date: Date, title: string) => void;
}) {
  return (
    // Reaches up through the band the app leaves above the tabs, so its border
    // runs to the window's top edge; its padding keeps the switch in line.
    <aside
      aria-label="Calendar"
      className="-mt-5 h-[calc(100%+--spacing(5))] w-85 shrink-0 overflow-y-auto border-l border-border px-5 pt-10.5 pb-6 max-lg:hidden pointer-coarse:pt-9"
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
      {mode === "days" ? (
        <CalendarEvents
          date={selectedDate}
          today={today}
          onAddToNotes={(title) => onAddEventNote(selectedDate, title)}
        />
      ) : null}
    </aside>
  );
}

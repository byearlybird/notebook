import { CalendarEvents } from "../calendar/calendar-events";
import { MonthCalendar } from "../shared/month-calendar";

export function HomeSidebar({
  selectedDate,
  today,
  onSelectDate,
  onAddEventNote,
}: {
  selectedDate: Date;
  today: Date;
  onSelectDate: (date: Date) => void;
  onAddEventNote: (date: Date, title: string) => void;
}) {
  return (
    // Reaches up through the band the app leaves above the tabs, so its border
    // runs to the window's top edge; its padding keeps the month in line.
    <aside
      aria-label="Calendar"
      className="-mt-5 h-[calc(100%+--spacing(5))] w-85 shrink-0 overflow-y-auto border-l border-border px-5 pt-10.5 pb-6 max-lg:hidden pointer-coarse:pt-9"
    >
      <MonthCalendar selectedDate={selectedDate} today={today} onSelectDate={onSelectDate} />
      <CalendarEvents
        date={selectedDate}
        today={today}
        onAddToNotes={(title) => onAddEventNote(selectedDate, title)}
      />
    </aside>
  );
}

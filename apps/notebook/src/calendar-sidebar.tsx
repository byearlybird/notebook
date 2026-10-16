import { AccountPanel } from "./account/account-panel.tsx";
import { MonthCalendar } from "./month-calendar.tsx";

export function CalendarSidebar({
  selectedDate,
  today,
  onSelectDate,
}: {
  selectedDate: Date;
  today: Date;
  onSelectDate: (date: Date) => void;
}) {
  return (
    <aside
      aria-label="Date navigation"
      className="flex h-full w-72 shrink-0 flex-col border-r border-border bg-surface px-4 pt-4 pb-6 max-lg:hidden"
    >
      <div className="min-h-0 flex-1 overflow-y-auto">
        <MonthCalendar selectedDate={selectedDate} today={today} onSelectDate={onSelectDate} />
      </div>
      <div className="border-t border-border pt-4">
        <AccountPanel />
      </div>
    </aside>
  );
}

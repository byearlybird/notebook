import { addDays, dateRange, isSameDay, startOfWeek } from "@studio/utils";
import { useEffect, useMemo, useState } from "react";
import { CalendarSidebar } from "./calendar-sidebar.tsx";
import { useDailyEntryDays } from "./entries/entry-queries.ts";
import { useEntryEditor } from "./use-entry-editor.ts";
import { WeekSidebar } from "./week-sidebar.tsx";
import { WeekView } from "./week-view.tsx";

const DAYS_PER_PAGE = 7 * 3;

/** The rendered span of days: a start date plus however many days follow it. */
type DateWindow = { start: Date; days: number };

/** The previous, current, and following weeks around `date`, Sunday first. */
function windowAround(date: Date): DateWindow {
  return { start: addDays(startOfWeek(date), -7), days: DAYS_PER_PAGE };
}

export function DailyNotesView() {
  const { actions, draft, editing } = useEntryEditor("day");
  const [today, setToday] = useState(() => new Date());
  const [selectedDate, setSelectedDate] = useState(today);
  const [scrollTargetDate, setScrollTargetDate] = useState(today);
  const [dateWindow, setDateWindow] = useState(() => windowAround(today));
  const [scrollRequest, setScrollRequest] = useState(0);
  // Refresh the visible date window at local midnight when the app stays open.
  useEffect(() => {
    const tomorrow = addDays(today, 1);
    const timeout = window.setTimeout(() => setToday(new Date()), tomorrow.getTime() - Date.now());
    return () => window.clearTimeout(timeout);
  }, [today]);

  const dates = useMemo(
    () => dateRange(dateWindow.start, dateWindow.days),
    [dateWindow.days, dateWindow.start],
  );
  const days = useDailyEntryDays(dates);

  const selectDate = (date: Date) => {
    actions.settleDraft();
    actions.commitEntry();
    setSelectedDate(date);
    setScrollTargetDate(date);
    // A jump to a distant month starts over rather than filling in every day
    // between here and there.
    setDateWindow(windowAround(date));
    setScrollRequest((request) => request + 1);
  };

  const followVisibleDate = (date: Date) => {
    setSelectedDate((current) => (isSameDay(current, date) ? current : date));
  };

  return (
    <>
      <CalendarSidebar selectedDate={selectedDate} today={today} onSelectDate={selectDate} />
      <WeekView
        days={days}
        editing={editing}
        draft={draft}
        actions={actions}
        scrollRequest={scrollRequest}
        scrollTarget={scrollTargetDate}
        onVisibleDateChange={followVisibleDate}
        onExtendPast={() =>
          setDateWindow((current) => ({
            start: addDays(current.start, -DAYS_PER_PAGE),
            days: current.days + DAYS_PER_PAGE,
          }))
        }
        onExtendFuture={() =>
          setDateWindow((current) => ({ ...current, days: current.days + DAYS_PER_PAGE }))
        }
      />
      <WeekSidebar selectedDate={selectedDate} today={today} />
    </>
  );
}

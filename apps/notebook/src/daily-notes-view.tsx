import {
  addDays,
  dateRange,
  isSameDay,
  localDayFromKey,
  localDayKey,
  startOfWeek,
} from "@studio/utils";
import { useEffect, useMemo, useState } from "react";
import { CalendarSidebar } from "./calendar-sidebar.tsx";
import { useDailyEntryDays, useWeeklyEntryNodes } from "./entries/entry-queries.ts";
import { useHabitActions } from "./entries/use-notebook.ts";
import { useDayHabits } from "./habits/habit-queries.ts";
import { MobileTopBar } from "./mobile-top-bar.tsx";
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
  // Timers don't fire while the machine sleeps, so catch up when the window
  // regains focus. Keep the same Date on the same day to avoid re-rendering.
  useEffect(() => {
    const refreshToday = () => {
      const now = new Date();
      setToday((current) => (isSameDay(current, now) ? current : now));
    };
    window.addEventListener("focus", refreshToday);
    return () => window.removeEventListener("focus", refreshToday);
  }, []);

  const dates = useMemo(
    () => dateRange(dateWindow.start, dateWindow.days),
    [dateWindow.days, dateWindow.start],
  );
  const days = useDailyEntryDays(dates);
  const habitsByDay = useDayHabits(dates);
  const habitActions = useHabitActions();
  const weekKey = localDayKey(startOfWeek(selectedDate));
  const weekStart = useMemo(() => localDayFromKey(weekKey), [weekKey]);
  const weekNodes = useWeeklyEntryNodes(weekKey, weekKey === localDayKey(startOfWeek(today)));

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
      <MobileTopBar
        selectedDate={selectedDate}
        today={today}
        weekStart={weekStart}
        weekNodes={weekNodes}
        onSelectDate={selectDate}
      />
      <WeekView
        days={days}
        habitsByDay={habitsByDay}
        editing={editing}
        draft={draft}
        actions={actions}
        onToggleHabit={(id, dayKey) => {
          habitActions.toggleHabit(id, dayKey).catch((error: unknown) => {
            console.error("Failed to save habit", error);
          });
        }}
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
      <WeekSidebar weekStart={weekStart} nodes={weekNodes} today={today} />
    </>
  );
}

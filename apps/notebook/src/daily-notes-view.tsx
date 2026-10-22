import {
  addDays,
  dateRange,
  isSameDay,
  localDayFromKey,
  localDayKey,
  startOfWeek,
} from "@studio/utils";
import { useMemo, useState } from "react";
import { useDailyEntryDays, useWeeklyEntryNodes } from "./entries/entry-queries.ts";
import { useHabitActions } from "./entries/use-notebook.ts";
import { useDayHabits, type DayHabit } from "./habits/habit-queries.ts";
import { HomeSidebar } from "./home-sidebar.tsx";
import { MobileTopBar } from "./mobile-top-bar.tsx";
import { useEntryEditor } from "./use-entry-editor.ts";
import { useToday } from "./use-today.ts";
import { WeekView } from "./week-view.tsx";

const DAYS_PER_PAGE = 7 * 3;

const NO_DAY_HABITS = new Map<string, DayHabit[]>();

/** The rendered span of days: a start date plus however many days follow it. */
type DateWindow = { start: Date; days: number };

/** The previous, current, and following weeks around `date`, Sunday first. */
function windowAround(date: Date): DateWindow {
  return { start: addDays(startOfWeek(date), -7), days: DAYS_PER_PAGE };
}

/** The days, scrolled to initialDate when the view opens. */
export function DailyNotesView({ initialDate }: { initialDate: Date }) {
  const { actions, editing } = useEntryEditor("day");
  const today = useToday();
  const [selectedDate, setSelectedDate] = useState(initialDate);
  const [scrollTargetDate, setScrollTargetDate] = useState(initialDate);
  const [dateWindow, setDateWindow] = useState(() => windowAround(initialDate));
  const [scrollRequest, setScrollRequest] = useState(0);

  const dates = useMemo(
    () => dateRange(dateWindow.start, dateWindow.days),
    [dateWindow.days, dateWindow.start],
  );
  const days = useDailyEntryDays(dates);
  const habitsByDay = useDayHabits(dates) ?? NO_DAY_HABITS;
  const habitActions = useHabitActions();
  const weekKey = localDayKey(startOfWeek(selectedDate));
  const weekStart = useMemo(() => localDayFromKey(weekKey), [weekKey]);
  const weekNodes = useWeeklyEntryNodes(weekKey, weekKey === localDayKey(startOfWeek(today)));

  const selectDate = (date: Date) => {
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
      <HomeSidebar
        selectedDate={selectedDate}
        today={today}
        onSelectDate={selectDate}
        weekStart={weekStart}
        weekNodes={weekNodes}
      />
    </>
  );
}

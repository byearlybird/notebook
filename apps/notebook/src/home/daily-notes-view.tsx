import { addDays, dateRange, isSameDay, startOfWeek } from "@studio/utils";
import { useMemo, useState } from "react";
import { useHomeEntries } from "../entries/entry-queries";
import { useHabitActions } from "../entries/use-notebook";
import { useDayHabits } from "../habits/habit-queries";
import type { DayHabit } from "../habits/habit-queries";
import { useWeekRecaps } from "../recaps/recap-queries";
import { HomeSidebar } from "./home-sidebar";
import { MobileTopBar } from "./mobile-top-bar";
import { MoveToDatePicker } from "../editor/move-to-date-picker";
import { useEntryEditor } from "../editor/use-entry-editor";
import { useToday } from "../use-today";
import { WeekView } from "./week-view";

const DAYS_PER_PAGE = 7 * 3;

const NO_DAY_HABITS = new Map<string, DayHabit[]>();

/** The rendered span of days: a start date plus however many days follow it. */
type DateWindow = { start: Date; days: number };

/** The previous, current, and following weeks around `date`, Monday first. */
function windowAround(date: Date): DateWindow {
  return { start: addDays(startOfWeek(date), -7), days: DAYS_PER_PAGE };
}

/** The days, scrolled to initialDate when the view opens. */
export function DailyNotesView({ initialDate }: { initialDate: Date }) {
  const { actions, editing, datePick } = useEntryEditor("day");
  const today = useToday();
  const [selectedDate, setSelectedDate] = useState(initialDate);
  const [scrollTargetDate, setScrollTargetDate] = useState(initialDate);
  const [dateWindow, setDateWindow] = useState(() => windowAround(initialDate));
  const [scrollRequest, setScrollRequest] = useState(0);

  const dates = useMemo(
    () => dateRange(dateWindow.start, dateWindow.days),
    [dateWindow.days, dateWindow.start],
  );
  const { days, pinned: pinnedNodes } = useHomeEntries(dates);
  const habitsByDay = useDayHabits(dates) ?? NO_DAY_HABITS;
  const habitActions = useHabitActions();
  const recapsByWeek = useWeekRecaps(dates);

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
        pinnedNodes={pinnedNodes}
        onSelectDate={selectDate}
      />
      <WeekView
        days={days}
        today={today}
        habitsByDay={habitsByDay}
        recapsByWeek={recapsByWeek}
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
        pinnedNodes={pinnedNodes}
      />
      <MoveToDatePicker datePick={datePick} today={today} />
    </>
  );
}

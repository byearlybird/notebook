import { save } from "@studio/app";
import { addDays, dateRange, isSameDay, localDayKey, startOfWeek } from "@studio/utils";
import type { DayKey } from "@studio/utils";
import { useMemo, useState } from "react";
import { HomeReadTick, useHomeEntries } from "../entries/use-home-entries";
import { useHabitActions } from "../entries/use-notebook";
import { habitWeeks } from "@studio/notebook-core/habits/habit-lanes";
import type { EntryDay } from "@studio/notebook-core/entries/entry-model";
import type { HabitLane } from "@studio/notebook-core/habits/habit-lanes";
import { useDayHabits } from "../habits/use-habits";
import type { DayHabit } from "@studio/notebook-core/habits/habit-queries";
import { useWeekRecaps } from "../recaps/recap-queries";
import type { HomeMode } from "./home-mode-switch";
import { HomeSidebar } from "./home-sidebar";
import { MobileTopBar } from "./mobile-top-bar";
import { MoveToDatePicker } from "../editor/move-to-date-picker";
import { useListEditing } from "../editor/use-list-editing";
import { useToday } from "../use-today";
import { WeekView } from "./week-view";
import { WeeksView } from "./weeks-view";

const DAYS_PER_PAGE = 7 * 3;

const NO_DAY_HABITS = new Map<DayKey, DayHabit[]>();

// Until the entries are read, so the days never show empty and then fill.
const NO_DAYS: EntryDay[] = [];

// Weeks mode reads its own weeks, so the days' queries read none meanwhile.
const NO_DATES: Date[] = [];

/** The rendered span of days: a start date plus however many days follow it. */
type DateWindow = { start: Date; days: number };

/** The previous, current, and following weeks around `date`, Monday first. */
function windowAround(date: Date): DateWindow {
  return { start: addDays(startOfWeek(date), -7), days: DAYS_PER_PAGE };
}

/** The days, scrolled to initialDate when the view opens. */
export function DailyNotesView({ initialDate }: { initialDate: Date }) {
  const editing = useListEditing();
  const today = useToday();
  const [selectedDate, setSelectedDate] = useState(initialDate);
  const [scrollTargetDate, setScrollTargetDate] = useState(initialDate);
  const [dateWindow, setDateWindow] = useState(() => windowAround(initialDate));
  const [scrollRequest, setScrollRequest] = useState(0);
  const [mode, setMode] = useState<HomeMode>("days");

  const dates = useMemo(
    () => (mode === "days" ? dateRange(dateWindow.start, dateWindow.days) : NO_DATES),
    [mode, dateWindow.days, dateWindow.start],
  );
  const { days, pinned: pinnedNodes, readTick, loaded } = useHomeEntries(dates);
  const habitsByDay = useDayHabits(dates) ?? NO_DAY_HABITS;
  const habitActions = useHabitActions();
  const recapsByWeek = useWeekRecaps(dates);
  const lanesByWeek = useMemo(() => {
    const mondays = dates.filter((date) => date.getDay() === 1);
    const weeks = habitWeeks(habitsByDay, mondays, today);
    return new Map<DayKey, HabitLane[]>(weeks.map((week) => [localDayKey(week.start), week.lanes]));
  }, [dates, habitsByDay, today]);

  const selectDate = (date: Date) => {
    setSelectedDate(date);
    setScrollTargetDate(date);
    // A jump to a distant month starts over rather than filling in every day
    // between here and there.
    setDateWindow(windowAround(date));
    setScrollRequest((request) => request + 1);
  };

  const openWeek = (weekStart: Date) => {
    selectDate(weekStart);
    setMode("days");
  };

  const followVisibleDate = (date: Date) => {
    setSelectedDate((current) => (isSameDay(current, date) ? current : date));
  };

  return (
    <HomeReadTick value={readTick}>
      <MobileTopBar
        selectedDate={selectedDate}
        today={today}
        pinnedNodes={pinnedNodes}
        mode={mode}
        onModeChange={setMode}
        onSelectDate={selectDate}
      />
      {mode === "weeks" ? (
        <WeeksView
          today={today}
          selectedDate={selectedDate}
          scrollRequest={scrollRequest}
          onOpenWeek={openWeek}
        />
      ) : (
        <WeekView
          days={loaded ? days : NO_DAYS}
          today={today}
          habitsByDay={habitsByDay}
          lanesByWeek={lanesByWeek}
          recapsByWeek={recapsByWeek}
          editing={editing}
          onToggleHabit={(id, dayKey) => save(habitActions.toggleHabit(id, dayKey))}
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
      )}
      <HomeSidebar
        selectedDate={selectedDate}
        mode={mode}
        onModeChange={setMode}
        today={today}
        onSelectDate={selectDate}
        pinnedNodes={pinnedNodes}
      />
      <MoveToDatePicker datePick={editing.datePick} today={today} />
    </HomeReadTick>
  );
}

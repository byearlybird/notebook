import { save, useToday } from "@studio/app";
import { addDays, dateRange, isSameDay, localDayKey, startOfWeek } from "@studio/utils";
import type { DayKey } from "@studio/utils";
import { useCallback, useEffect, useEffectEvent, useMemo, useState } from "react";
import { $homeTodayRequest } from "../app/router";
import { useHomeEntries } from "../entries/use-home-entries";
import { useHabitActions } from "../entries/use-notebook";
import { habitWeeks } from "../habits/habit-lanes";
import type { HabitLane } from "../habits/habit-lanes";
import { useDayHabits } from "../habits/use-habits";
import type { DayHabit } from "../habits/habit-queries";
import type { HabitID } from "../habits/habit-schema";
import { useWeekRecaps } from "../recaps/recap-queries";
import type { HomeMode } from "./home-mode-switch";
import { HomeSidebar } from "./home-sidebar";
import { MobileTopBar } from "./mobile-top-bar";
import { MoveToDatePicker } from "../editor/move-to-date-picker";
import { useDatePick } from "../editor/use-date-pick";
import { useEntryEditor } from "../editor/use-entry-editor";
import { useRowSelectionKeys } from "../editor/use-row-selection-keys";
import { WeekView } from "./week-view";
import { WeeksView } from "./weeks-view";

const DAYS_PER_PAGE = 7 * 3;

const NO_DAY_HABITS = new Map<DayKey, DayHabit[]>();

// Weeks mode reads its own weeks, so the days' queries read none meanwhile.
const NO_DATES: Date[] = [];

/** The rendered span of days: a start date plus however many days follow it. */
type DateWindow = { start: Date; days: number };

/** The previous, current, and following weeks around `date`, Monday first. */
function windowAround(date: Date): DateWindow {
  return { start: addDays(startOfWeek(date), -7), days: DAYS_PER_PAGE };
}

/** The days, scrolled to initialDate when the view opens, or to today without one. */
export function DailyNotesView({ initialDate }: { initialDate?: Date }) {
  const today = useToday();
  const [selectedDate, setSelectedDate] = useState(initialDate ?? today);
  const [scrollTargetDate, setScrollTargetDate] = useState(initialDate ?? today);
  const [dateWindow, setDateWindow] = useState(() => windowAround(initialDate ?? today));
  const [scrollRequest, setScrollRequest] = useState(0);
  const [mode, setMode] = useState<HomeMode>("days");

  const dates = useMemo(
    () => (mode === "days" ? dateRange(dateWindow.start, dateWindow.days) : NO_DATES),
    [mode, dateWindow.days, dateWindow.start],
  );
  const days = useHomeEntries(dates);
  const dayNodes = useMemo(() => days.flatMap((day) => day.entries), [days]);
  const editor = useEntryEditor(dayNodes);
  const { dispatch } = editor;
  useRowSelectionKeys(editor, dayNodes);
  const { datePick, pickDateFor } = useDatePick(dispatch);
  const habitsByDay = useDayHabits(dates) ?? NO_DAY_HABITS;
  const habitActions = useHabitActions();
  const recapsByWeek = useWeekRecaps(dates);
  const lanesByWeek = useMemo(() => {
    const mondays = dates.filter((date) => date.getDay() === 1);
    const weeks = habitWeeks(habitsByDay, mondays, today);
    return new Map<DayKey, HabitLane[]>(weeks.map((week) => [localDayKey(week.start), week.lanes]));
  }, [dates, habitsByDay, today]);

  // Stable, like the editor and the date picker's opener, so a day re-renders
  // only when its own entries or habits change.
  const toggleHabit = useCallback(
    (id: HabitID, dayKey: DayKey) => save(habitActions.toggleHabit(id, dayKey)),
    [habitActions],
  );

  const selectDate = (date: Date) => {
    dispatch({ kind: "commit" });
    setSelectedDate(date);
    setScrollTargetDate(date);
    // A jump to a distant month starts over rather than filling in every day
    // between here and there.
    setDateWindow(windowAround(date));
    setScrollRequest((request) => request + 1);
  };

  // Pressing the Home tab while here; `listen` skips the current count, so opening Home doesn't.
  const returnToToday = useEffectEvent(() => selectDate(today));
  useEffect(() => $homeTodayRequest.listen(() => returnToToday()), []);

  const openWeek = (weekStart: Date) => {
    selectDate(weekStart);
    setMode("days");
  };

  const followVisibleDate = (date: Date) => {
    setSelectedDate((current) => (isSameDay(current, date) ? current : date));
  };

  const changeMode = (next: HomeMode) => {
    dispatch({ kind: "commit" });
    setMode(next);
  };

  return (
    <>
      <MobileTopBar
        selectedDate={selectedDate}
        today={today}
        mode={mode}
        onModeChange={changeMode}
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
          days={days}
          today={today}
          habitsByDay={habitsByDay}
          lanesByWeek={lanesByWeek}
          recapsByWeek={recapsByWeek}
          editor={editor}
          onPickDate={pickDateFor}
          onToggleHabit={toggleHabit}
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
        onModeChange={changeMode}
        today={today}
        onSelectDate={selectDate}
      />
      <MoveToDatePicker datePick={datePick} today={today} />
    </>
  );
}

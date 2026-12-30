import { useCallback, useEffect, useEffectEvent, useMemo, useState } from "react";
import { save } from "../shared/save";
import { useToday } from "../shared/use-today";
import { addDays, dateRange, isSameDay, startOfWeek } from "../utils/date";
import type { DayKey } from "../utils/date";
import { $homeTodayRequest } from "../app/router";
import { useHomeEntries } from "../entries/use-home-entries";
import { useHabitActions } from "../use-notebook";
import { habitWeeks } from "../libs/habits/habit-lanes";
import { useDayHabits } from "../habits/use-habits";
import type { DayHabit } from "../libs/habits/habit-queries";
import type { HabitID } from "../libs/habits/habit-schema";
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

const NO_DATES: Date[] = [];

type DateWindow = { start: Date; days: number };

function windowAround(date: Date): DateWindow {
  return { start: addDays(startOfWeek(date), -7), days: DAYS_PER_PAGE };
}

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
    return habitWeeks(habitsByDay, mondays);
  }, [dates, habitsByDay]);

  const toggleHabit = useCallback(
    (id: HabitID, dayKey: DayKey) => save(habitActions.toggleHabit(id, dayKey)),
    [habitActions],
  );

  const selectDate = (date: Date) => {
    dispatch({ kind: "commit" });
    setSelectedDate(date);
    setScrollTargetDate(date);
    setDateWindow(windowAround(date));
    setScrollRequest((request) => request + 1);
  };

  // `listen` skips the current count, so opening Home doesn't trigger this.
  const returnToToday = useEffectEvent(() => selectDate(today));
  useEffect(() => $homeTodayRequest.listen(() => returnToToday()), []);

  // Scrolling near an edge asks on every frame, so only the first ask for the window shown counts.
  const extendWindow = (extended: DateWindow) => {
    setDateWindow((current) => (current === dateWindow ? extended : current));
  };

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
            extendWindow({
              start: addDays(dateWindow.start, -DAYS_PER_PAGE),
              days: dateWindow.days + DAYS_PER_PAGE,
            })
          }
          onExtendFuture={() =>
            extendWindow({ ...dateWindow, days: dateWindow.days + DAYS_PER_PAGE })
          }
        />
      )}
      <HomeSidebar
        selectedDate={selectedDate}
        mode={mode}
        onModeChange={changeMode}
        today={today}
        onSelectDate={selectDate}
        onAddEventNote={(date, title) => dispatch({ kind: "addEventNote", date, title })}
      />
      <MoveToDatePicker datePick={datePick} today={today} />
    </>
  );
}

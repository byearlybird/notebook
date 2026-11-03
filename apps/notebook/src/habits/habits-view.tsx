import { save } from "@studio/app";
import { CalendarCheckIcon, SlidersHorizontalIcon } from "@phosphor-icons/react";
import { Button, DrawerCloseButton, EmptyState, Sheet, useIsDesktop } from "@studio/ui";
import {
  addDays,
  dateRange,
  formatCalendarDate,
  formatDateRange,
  isSameDay,
  localDayFromKey,
  localDayKey,
  startOfWeek,
} from "@studio/utils";
import type { DayKey } from "@studio/utils";
import { cva } from "class-variance-authority";
import { useMemo, useState } from "react";
import { useHabitActions } from "../entries/use-notebook";
import { TabPage } from "../layout/tab-page";
import { useToday } from "../use-today";
import { HabitIcon } from "./habit-icon";
import { habitWeeks, laneCount } from "@studio/notebook-core/habits/habit-lanes";
import type { HabitLane, HabitWeek } from "@studio/notebook-core/habits/habit-lanes";
import { HabitPanel } from "./habit-panel";
import { useDayHabits } from "./use-habits";
import type { Habit, HabitID } from "@studio/notebook-core/habits/habit-schema";

const WEEKS_PER_PAGE = 8;

const dayLabel = cva("py-0.5 text-center text-micro tabular-nums", {
  variants: {
    today: { true: "font-semibold text-accent", false: "text-text-muted" },
  },
});

/**
 * A row of lanes per week, newest first: each habit's days stamped where it
 * was done and dotted where it was missed. Tapping a day marks it or undoes it.
 * Habits are added and archived from a drawer here.
 */
export function HabitsView() {
  const today = useToday();
  const { toggleHabit } = useHabitActions();
  const [weekCount, setWeekCount] = useState(WEEKS_PER_PAGE);
  const [manageOpen, setManageOpen] = useState(false);
  const isDesktop = useIsDesktop();

  const thisWeekKey = localDayKey(startOfWeek(today));
  // Keyed by the week's day key, so a new Date for the same day reads nothing again.
  const { weekStarts, dates } = useMemo(() => {
    const thisWeek = localDayFromKey(thisWeekKey);
    const oldest = addDays(thisWeek, -7 * (weekCount - 1));
    return {
      weekStarts: Array.from({ length: weekCount }, (_, back) => addDays(thisWeek, -7 * back)),
      dates: dateRange(oldest, 7 * weekCount),
    };
  }, [thisWeekKey, weekCount]);
  const byDay = useDayHabits(dates);

  const weeks = useMemo(
    () => byDay && habitWeeks(byDay, weekStarts, today),
    [byDay, weekStarts, today],
  );
  const shownWeeks = weeks?.filter((week) => week.lanes.length > 0) ?? [];
  // The oldest week read having no habits means none began before it. Only an
  // archived habit done before a week with none would be missed.
  const hasEarlier = (weeks?.at(-1)?.lanes.length ?? 0) > 0;
  // A phone's lanes show only icons, so it names every habit they show up top.
  const shownHabits = new Map<HabitID, Habit>(
    shownWeeks.flatMap((week) => week.lanes.map((lane) => [lane.habit.id, lane.habit])),
  );

  const openManage = () => setManageOpen(true);
  const toggle = (id: HabitID, dayKey: DayKey) => {
    save(toggleHabit(id, dayKey));
  };

  return (
    <TabPage
      title="Habits"
      actions={
        <Button
          intent="ghost"
          size="icon"
          aria-label="Manage habits"
          aria-haspopup="dialog"
          onClick={openManage}
        >
          <SlidersHorizontalIcon aria-hidden="true" />
        </Button>
      }
    >
      <header className="flex items-center gap-2 py-2 max-lg:hidden">
        <h1 className="flex-1 font-display text-heading font-semibold">Habits</h1>
        <Button intent="ghost" size="sm" aria-haspopup="dialog" onClick={openManage}>
          <SlidersHorizontalIcon aria-hidden="true" />
          Manage
        </Button>
      </header>
      {shownHabits.size > 0 ? (
        <ul className="flex flex-wrap gap-x-4 gap-y-1 pt-3 sm:hidden">
          {[...shownHabits.values()].map((habit) => (
            <li
              key={habit.id}
              className="flex items-center gap-1.5 text-label text-text-muted [&>svg]:size-3.5"
            >
              <HabitIcon icon={habit.icon} />
              {habit.name}
            </li>
          ))}
        </ul>
      ) : null}
      {weeks && shownWeeks.length === 0 ? (
        <div className="my-auto flex flex-col items-center pb-12">
          <EmptyState
            icon={CalendarCheckIcon}
            title="No habits yet"
            detail="Add up to three, then stamp each day you keep them."
          />
          <Button size="sm" aria-haspopup="dialog" onClick={openManage}>
            Add a habit
          </Button>
        </div>
      ) : null}
      {shownWeeks.map((week) => (
        <WeekLanes key={week.start.getTime()} week={week} today={today} onToggle={toggle} />
      ))}
      {hasEarlier ? (
        <Button
          intent="ghost"
          size="sm"
          className="mt-3 self-center"
          onClick={() => setWeekCount((count) => count + WEEKS_PER_PAGE)}
        >
          Earlier weeks
        </Button>
      ) : null}

      <Sheet open={manageOpen} onOpenChange={setManageOpen} title="Habits">
        {isDesktop ? <DrawerCloseButton /> : null}
        <HabitPanel />
      </Sheet>
    </TabPage>
  );
}

function weekTitle(start: Date, today: Date): string {
  const thisWeek = startOfWeek(today);
  if (isSameDay(start, thisWeek)) return "This week";
  if (isSameDay(start, addDays(thisWeek, -7))) return "Last week";
  return formatDateRange(start, addDays(start, 6), { now: today });
}

function WeekLanes({
  week,
  today,
  onToggle,
}: {
  week: HabitWeek;
  today: Date;
  onToggle: (id: HabitID, dayKey: DayKey) => void;
}) {
  const title = weekTitle(week.start, today);
  const days = dateRange(week.start, 7);
  const todayIndex = days.findIndex((date) => isSameDay(date, today));
  return (
    <section aria-label={title} className="border-b border-border pt-3 pb-3">
      <h2 className="mb-1 font-display text-label font-semibold">{title}</h2>
      <div className="relative isolate grid grid-cols-[1.25rem_repeat(7,minmax(0,1fr))_2rem] items-center gap-x-0.5 sm:grid-cols-[8rem_repeat(7,minmax(0,1fr))_2.5rem]">
        {/* Today's column is one shape from its label to the last lane. Being
            absolutely positioned, it takes no cell from the lanes, and with
            no row given it spans the grid's full height. */}
        {todayIndex === -1 ? null : (
          <span
            aria-hidden="true"
            className="absolute inset-0 -z-10 rounded-detail bg-surface"
            style={{ gridColumn: `${todayIndex + 2} / span 1` }}
          />
        )}
        <span />
        {days.map((date, index) => (
          <span key={date.getTime()} className={dayLabel({ today: index === todayIndex })}>
            {date.toLocaleDateString(undefined, { weekday: "narrow" })} {date.getDate()}
          </span>
        ))}
        <span />
        {week.lanes.map((lane) => (
          <Lane key={lane.habit.id} lane={lane} today={today} onToggle={onToggle} />
        ))}
      </div>
    </section>
  );
}

function Lane({
  lane,
  today,
  onToggle,
}: {
  lane: HabitLane;
  today: Date;
  onToggle: (id: HabitID, dayKey: DayKey) => void;
}) {
  const { habit } = lane;
  return (
    <>
      <span className="flex min-w-0 items-center gap-2 text-label text-text-muted [&>svg]:size-3.5 [&>svg]:shrink-0">
        <HabitIcon icon={habit.icon} />
        <span className="truncate max-sm:sr-only">{habit.name}</span>
      </span>
      {lane.days.map((day) => {
        if (day.state === "none") {
          return <span key={day.dayKey} className="h-7 pointer-coarse:h-9" />;
        }
        return (
          <button
            key={day.dayKey}
            type="button"
            aria-pressed={day.state === "done"}
            aria-label={`${habit.name}, ${formatCalendarDate(day.date, { weekday: true, now: today })}`}
            className="flex h-7 items-center justify-center rounded-detail transition-colors pointer-coarse:h-9 hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring motion-reduce:transition-none [&>svg]:size-4"
            onClick={() => onToggle(habit.id, day.dayKey)}
          >
            {day.state === "done" ? (
              <HabitIcon icon={habit.icon} filled />
            ) : (
              <span aria-hidden="true" className="size-1 rounded-full bg-border-strong" />
            )}
          </button>
        );
      })}
      <span className="text-right text-caption text-text-muted tabular-nums">
        {laneCount(lane)}
      </span>
    </>
  );
}

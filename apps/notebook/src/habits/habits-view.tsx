import {
  CalendarCheckIcon,
  CaretLeftIcon,
  CaretRightIcon,
  PencilSimpleIcon,
} from "@phosphor-icons/react";
import { save, useToday } from "@studio/app";
import { Button, Card, EmptyState } from "@studio/ui";
import {
  addDays,
  addMonths,
  dateRange,
  formatMonthYear,
  isSameDay,
  localDayKey,
  plural,
  startOfMonth,
  startOfWeek,
} from "@studio/utils";
import { cva } from "class-variance-authority";
import { useMemo, useState } from "react";
import { TabPage } from "../app/tab-page";
import { doneByWeek, habitStrips } from "./habit-chart";
import type { HabitStrip } from "./habit-chart";
import { HabitIcon } from "./habit-icon";
import { HabitDrawer } from "./habit-panel";
import { useDayHabits } from "./use-habits";
import { useHabitActions } from "../entries/use-notebook";
import type { HabitID } from "./habit-schema";

const WEEKS_SHOWN = 12;

const dayCell = cva("h-5 min-w-0 flex-1 rounded-xs", {
  variants: {
    done: { true: "bg-accent-fill", false: "bg-surface-hover" },
    today: { true: "ring-1 ring-text ring-offset-1 ring-offset-surface", false: "" },
    // A wider gap before each Monday, so the strip reads as weeks.
    weekStart: { true: "ml-1", false: "" },
  },
});

const axisDay = cva("w-0 flex-1 text-micro whitespace-nowrap tabular-nums lg:text-center", {
  variants: {
    today: { true: "font-bold text-text", false: "text-text-muted" },
    weekStart: { true: "ml-1", false: "" },
    // A phone's cells are too narrow for a number under each.
    labelled: { true: "", false: "max-lg:invisible" },
  },
});

function startsWeek(date: Date, index: number): boolean {
  return index > 0 && date.getDay() === 1;
}

/**
 * Each habit's days read back: a month as a strip per habit, and the days done in each of the last
 * weeks. Habits are added and edited here, and a habit's icon in the month marks today done, as in
 * Home's day header, where any day is marked.
 */
export function HabitsView() {
  const today = useToday();
  const [month, setMonth] = useState(() => startOfMonth(today));
  const [managing, setManaging] = useState(false);
  const habitActions = useHabitActions();

  const monthDates = useMemo(
    () => dateRange(month, addDays(addMonths(month, 1), -1).getDate()),
    [month],
  );
  const weekDates = useMemo(
    () => dateRange(addDays(startOfWeek(today), -7 * (WEEKS_SHOWN - 1)), 7 * WEEKS_SHOWN),
    [today],
  );
  const monthByDay = useDayHabits(monthDates);
  const weeksByDay = useDayHabits(weekDates);
  if (!monthByDay || !weeksByDay) return <TabPage title="Habits" />;

  const monthStrips = habitStrips(monthByDay, monthDates);
  const monthName = formatMonthYear(month);
  const hasHabits = monthStrips.length > 0;
  // One drawer for both states: it stays open as the first habit added replaces the empty state.
  return (
    <TabPage
      title="Habits"
      className="gap-6"
      actions={
        hasHabits && (
          <Button
            intent="ghost"
            size="icon"
            aria-label="Edit habits"
            aria-haspopup="dialog"
            onClick={() => setManaging(true)}
          >
            <PencilSimpleIcon aria-hidden="true" />
          </Button>
        )
      }
    >
      {hasHabits ? (
        <>
          <section aria-label={monthName} className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-body font-medium">{monthName}</h2>
              <div className="flex items-center gap-1">
                <Button
                  aria-label="Previous month"
                  intent="ghost"
                  size="icon-sm"
                  onClick={() => setMonth(addMonths(month, -1))}
                >
                  <CaretLeftIcon aria-hidden="true" />
                </Button>
                <Button
                  aria-label="Next month"
                  intent="ghost"
                  size="icon-sm"
                  disabled={addMonths(month, 1) > today}
                  onClick={() => setMonth(addMonths(month, 1))}
                >
                  <CaretRightIcon aria-hidden="true" />
                </Button>
              </div>
            </div>
            {isSameDay(month, startOfMonth(today)) && (
              <p className="-mt-1 text-caption text-text-muted">
                Tap a habit's icon to mark it done today.
              </p>
            )}
            <Card className="gap-3 p-4">
              {monthStrips.map((strip) => (
                <MonthStrip
                  key={strip.habit.id}
                  strip={strip}
                  monthName={monthName}
                  onToggleToday={(id) => save(habitActions.toggleHabit(id, localDayKey(today)))}
                  today={today}
                />
              ))}
              <div className="grid grid-cols-[1fr_auto] gap-x-3 lg:grid-cols-[11rem_1fr_4rem]">
                <div
                  aria-hidden="true"
                  className="col-span-2 flex gap-0.5 lg:col-span-1 lg:col-start-2"
                >
                  {monthDates.map((date, index) => {
                    const weekStart = startsWeek(date, index);
                    return (
                      <span
                        key={date.getDate()}
                        className={axisDay({
                          today: isSameDay(date, today),
                          weekStart,
                          labelled: index === 0 || weekStart,
                        })}
                      >
                        {date.getDate()}
                      </span>
                    );
                  })}
                </div>
              </div>
            </Card>
          </section>

          <section aria-labelledby="habit-weeks-heading" className="flex flex-col gap-2">
            <h2 id="habit-weeks-heading" className="text-label font-semibold text-text-muted">
              Days done per week, last {WEEKS_SHOWN} weeks
            </h2>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {habitStrips(weeksByDay, weekDates).map((strip) => (
                <WeekBars key={strip.habit.id} strip={strip} />
              ))}
            </div>
          </section>
        </>
      ) : (
        <div className="my-auto flex flex-col items-center pb-12">
          <EmptyState
            icon={CalendarCheckIcon}
            title="No habits yet"
            detail="Add one, then tick it off from each day's header on Home."
          />
          <Button size="sm" aria-haspopup="dialog" onClick={() => setManaging(true)}>
            Add a habit
          </Button>
        </div>
      )}
      <HabitDrawer open={managing} onOpenChange={setManaging} />
    </TabPage>
  );
}

function MonthStrip({
  strip,
  monthName,
  today,
  onToggleToday,
}: {
  strip: HabitStrip;
  monthName: string;
  today: Date;
  onToggleToday: (id: HabitID) => void;
}) {
  const { habit, days, doneCount } = strip;
  const count = plural(doneCount, "day");
  // Only the month that holds today can mark it; an earlier month shows the icon alone.
  const todayInMonth = days.find((day) => isSameDay(day.date, today));
  return (
    <div className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1.5 lg:grid-cols-[11rem_1fr_4rem]">
      <span className="flex min-w-0 items-center gap-2 text-body [&>svg]:size-4 [&>svg]:shrink-0">
        {todayInMonth ? (
          // Like the habit buttons in Home's day header: the icon fills in once today is done.
          <Button
            intent="ghost"
            size="icon-sm"
            className="-m-2 [&>svg]:size-4"
            aria-label={`${habit.name} today`}
            aria-pressed={todayInMonth.done}
            onClick={() => onToggleToday(habit.id)}
          >
            <HabitIcon icon={habit.icon} done={todayInMonth.done} />
          </Button>
        ) : (
          <HabitIcon icon={habit.icon} />
        )}
        <span className="truncate">{habit.name}</span>
      </span>
      <div
        role="img"
        aria-label={`${habit.name}: ${count} in ${monthName}`}
        className="order-last col-span-2 flex gap-0.5 lg:order-none lg:col-span-1"
      >
        {days.map(({ date, done }, index) => (
          <span
            key={date.getDate()}
            className={dayCell({
              done,
              today: isSameDay(date, today),
              weekStart: startsWeek(date, index),
            })}
          />
        ))}
      </div>
      <span aria-hidden="true" className="text-caption text-text-muted tabular-nums lg:text-right">
        {count}
      </span>
    </div>
  );
}

function WeekBars({ strip }: { strip: HabitStrip }) {
  const counts = doneByWeek(strip.days);
  return (
    <Card render={<section aria-label={strip.habit.name} />} className="gap-2.5 p-3">
      <h3 className="flex items-center gap-1.5 text-label font-semibold [&>svg]:size-3.5 [&>svg]:shrink-0">
        <HabitIcon icon={strip.habit.icon} />
        <span className="truncate">{strip.habit.name}</span>
      </h3>
      <div
        role="img"
        aria-label={`Days done in each week, oldest first: ${counts.join(", ")}`}
        className="flex h-11 items-end gap-0.5 border-b border-border-strong"
      >
        {counts.map((count, week) => (
          <span
            key={week}
            className="min-h-0.5 flex-1 rounded-t-xs bg-accent-fill"
            style={{ height: `${(count / 7) * 100}%` }}
          />
        ))}
      </div>
      <p className="text-caption text-text-muted tabular-nums">This week: {counts.at(-1) ?? 0}</p>
    </Card>
  );
}

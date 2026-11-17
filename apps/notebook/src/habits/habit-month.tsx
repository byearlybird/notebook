import { CaretLeftIcon, CaretRightIcon } from "@phosphor-icons/react";
import { Button, Card } from "@studio/ui";
import {
  addMonths,
  formatCalendarDate,
  formatMonthYear,
  isSameDay,
  localDayKey,
} from "@studio/utils";
import type { DayKey } from "@studio/utils";
import { cva } from "class-variance-authority";
import { compareHabits } from "./habit-queries";
import type { DayHabit } from "./habit-queries";
import type { Habit, HabitID } from "./habit-schema";

const WEEKDAYS = ["M", "T", "W", "T", "F", "S", "S"];

const dot = cva("size-1.5 rounded-full", {
  variants: {
    state: { done: "bg-accent-fill", missed: "bg-border-strong", none: "bg-transparent" },
  },
});

const dayNumber = cva("text-label tabular-nums", {
  variants: { today: { true: "font-bold text-accent", false: "" } },
});

/**
 * A month of days, each with a dot per habit the month shows: filled where it
 * was done, grey where it was missed. Only to read: days are marked from the
 * day header on Home.
 */
export function HabitMonth({
  month,
  weeks,
  byDay,
  today,
  onMonthChange,
}: {
  /** Its first day. */
  month: Date;
  /** `monthGrid(month)`. */
  weeks: Date[][];
  /** What each day in weeks shows; undefined until read. */
  byDay: Map<DayKey, DayHabit[]> | undefined;
  today: Date;
  onMonthChange: (month: Date) => void;
}) {
  const todayKey = localDayKey(today);
  const inMonth = (date: Date) => date.getMonth() === month.getMonth();
  // One slot per habit the month shows, in the same place each day, as the lanes had.
  const habits = new Map<HabitID, Habit>();
  for (const date of weeks.flat().filter(inMonth)) {
    for (const { habit } of byDay?.get(localDayKey(date)) ?? []) habits.set(habit.id, habit);
  }
  const slots = [...habits.values()].toSorted(compareHabits);
  const isLatest = addMonths(month, 1) > today;

  return (
    <section aria-label={formatMonthYear(month)} className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <Button
          intent="ghost"
          size="icon-sm"
          aria-label="Previous month"
          onClick={() => onMonthChange(addMonths(month, -1))}
        >
          <CaretLeftIcon />
        </Button>
        <h2 className="text-subhead">{formatMonthYear(month)}</h2>
        <Button
          intent="ghost"
          size="icon-sm"
          aria-label="Next month"
          disabled={isLatest}
          onClick={() => onMonthChange(addMonths(month, 1))}
        >
          <CaretRightIcon />
        </Button>
      </div>
      <Card className="grid grid-cols-7 gap-0.5 p-2.5">
        {WEEKDAYS.map((label, index) => (
          <span
            key={index}
            aria-hidden="true"
            className="pb-1 text-center text-micro text-text-muted"
          >
            {label}
          </span>
        ))}
        {weeks.flat().map((date) => {
          const key = localDayKey(date);
          if (!inMonth(date)) return <span key={key} />;
          // ISO calendar dates have the same lexical and chronological order.
          const future = key > todayKey;
          const shown = byDay?.get(key) ?? [];
          const states = slots.map((habit) => {
            const dayHabit = shown.find((d) => d.habit.id === habit.id);
            if (dayHabit?.done) return { habit, state: "done" as const };
            if (dayHabit?.due && !future) return { habit, state: "missed" as const };
            return { habit, state: "none" as const };
          });
          const isToday = isSameDay(date, today);
          const done = states.filter((s) => s.state === "done").map((s) => s.habit.name);
          return (
            <div
              key={key}
              aria-label={`${formatCalendarDate(date, { now: today })}${done.length > 0 ? `: ${done.join(", ")}` : ""}`}
              className={`flex flex-col items-center gap-1 rounded-detail py-1.5 ${isToday ? "bg-surface-hover" : ""} ${future ? "opacity-35" : ""}`}
            >
              <span className={dayNumber({ today: isToday })}>{date.getDate()}</span>
              <span aria-hidden="true" className="flex h-1.5 gap-0.5">
                {states.map(({ habit, state }) => (
                  <span key={habit.id} className={dot({ state })} />
                ))}
              </span>
            </div>
          );
        })}
      </Card>
    </section>
  );
}

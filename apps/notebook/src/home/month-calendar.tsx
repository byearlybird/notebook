import { CalendarDotIcon, CaretLeftIcon, CaretRightIcon } from "@phosphor-icons/react";
import { Button } from "@studio/ui";
import {
  addMonths,
  formatFullDate,
  formatMonthYear,
  isSameDay,
  localDayKey,
  monthGrid,
  startOfMonth,
  startOfWeek,
} from "@studio/utils";
import { cva } from "class-variance-authority";
import { useMemo, useState } from "react";
import { formatWeek } from "../recaps/recap-week";

const weekdayInitials = ["M", "T", "W", "T", "F", "S", "S"] as const;

const dayCellVariants = cva(
  "relative size-8 rounded-content max-lg:pointer-coarse:size-11 text-caption transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring",
  {
    variants: {
      selected: {
        true: "bg-accent-fill text-on-fill",
        false: "text-text hover:bg-surface-hover",
      },
      today: {
        true: "ring-1 ring-accent ring-inset",
        false: "",
      },
      outsideMonth: {
        true: "text-text-disabled hover:text-text-muted",
        false: "",
      },
    },
    compoundVariants: [
      {
        outsideMonth: true,
        selected: true,
        className: "text-on-fill hover:text-on-fill",
      },
    ],
    defaultVariants: {
      selected: false,
      today: false,
      outsideMonth: false,
    },
  },
);

const weekRowVariants = cva(
  "group grid h-8 w-full grid-cols-7 rounded-content text-caption transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring max-lg:pointer-coarse:h-11",
  {
    variants: {
      selected: {
        true: "bg-accent-fill text-on-fill",
        false: "text-text enabled:hover:bg-surface-hover disabled:text-text-disabled",
      },
    },
    defaultVariants: {
      selected: false,
    },
  },
);

// A day inside a week row; the row's `aria-pressed` restyles it on the fill.
const weekDayVariants = cva("flex items-center justify-center rounded-content", {
  variants: {
    today: {
      // Accent would vanish on a picked week's accent fill, so today's ring
      // there takes the primary action color.
      true: "ring-1 ring-accent ring-inset group-aria-pressed:ring-action",
      false: "",
    },
    outsideMonth: {
      true: "text-text-disabled group-aria-pressed:text-on-fill",
      false: "",
    },
  },
  defaultVariants: {
    today: false,
    outsideMonth: false,
  },
});

/** What a pick in the calendar chooses: a day, or the week a row holds. */
type CalendarUnit = "day" | "week";

/**
 * The month to jump around in. With `unit` "week", each row is one button that
 * picks its week, handing `onSelectDate` the Monday; weeks after this one
 * can't be picked, since nothing has been written in them yet.
 */
export function MonthCalendar({
  selectedDate,
  today,
  unit = "day",
  onSelectDate,
}: {
  selectedDate: Date;
  today: Date;
  unit?: CalendarUnit;
  onSelectDate: (date: Date) => void;
}) {
  const selectedKey = localDayKey(selectedDate);
  const [visibleMonth, setVisibleMonth] = useState(() => startOfMonth(selectedDate));
  const [lastSelectedKey, setLastSelectedKey] = useState(selectedKey);
  const grid = useMemo(() => monthGrid(visibleMonth), [visibleMonth]);

  // Scrolling or choosing a day keeps the calendar on that date's month. A
  // picked week starts on its Monday, often in the month before, so the
  // calendar stays put while that week is one of its rows.
  if (selectedKey !== lastSelectedKey) {
    setLastSelectedKey(selectedKey);
    const weekShown =
      unit === "week" && grid.some((week) => week.some((date) => isSameDay(date, selectedDate)));
    if (!weekShown) setVisibleMonth(startOfMonth(selectedDate));
  }

  const thisWeek = startOfWeek(today);
  const selectedWeek = startOfWeek(selectedDate);
  // What "go to today" goes to, and what it compares with: today's week in week unit.
  const current = unit === "week" ? thisWeek : today;
  const selected = unit === "week" ? selectedWeek : selectedDate;

  return (
    <section aria-label="Calendar">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-display text-body font-medium">{formatMonthYear(visibleMonth)}</h2>
        <div className="flex items-center gap-1">
          <Button
            aria-label="Previous month"
            intent="ghost"
            onClick={() => setVisibleMonth((month) => addMonths(month, -1))}
            size="icon-sm"
          >
            <CaretLeftIcon aria-hidden="true" />
          </Button>
          <Button
            aria-label={unit === "week" ? "Go to this week" : "Go to today"}
            aria-pressed={isSameDay(selected, current)}
            intent="ghost"
            onClick={() => {
              setVisibleMonth(startOfMonth(today));
              onSelectDate(current);
            }}
            size="icon-sm"
          >
            <CalendarDotIcon aria-hidden="true" />
          </Button>
          <Button
            aria-label="Next month"
            intent="ghost"
            onClick={() => setVisibleMonth((month) => addMonths(month, 1))}
            size="icon-sm"
          >
            <CaretRightIcon aria-hidden="true" />
          </Button>
        </div>
      </div>

      <table className="mt-2 w-full table-fixed border-separate border-spacing-0.5">
        <thead>
          <tr>
            {weekdayInitials.map((initial, index) => (
              <th
                className="text-caption font-normal text-text-muted"
                key={`${initial}-${index}`}
                scope="col"
              >
                {initial}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {grid.map((week, weekIndex) => (
            <tr key={weekIndex}>
              {unit === "week" ? (
                <td colSpan={7}>
                  <WeekRow
                    days={week}
                    visibleMonth={visibleMonth}
                    selectedWeek={selectedWeek}
                    thisWeek={thisWeek}
                    today={today}
                    onSelect={onSelectDate}
                  />
                </td>
              ) : (
                week.map((date) => (
                  <td className="text-center" key={localDayKey(date)}>
                    <DayCell
                      date={date}
                      outsideMonth={date.getMonth() !== visibleMonth.getMonth()}
                      selected={isSameDay(date, selectedDate)}
                      today={isSameDay(date, today)}
                      onSelect={onSelectDate}
                    />
                  </td>
                ))
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function DayCell({
  date,
  outsideMonth,
  selected,
  today,
  onSelect,
}: {
  date: Date;
  outsideMonth: boolean;
  selected: boolean;
  today: boolean;
  onSelect: (date: Date) => void;
}) {
  const label = formatFullDate(date, { weekday: true });

  return (
    <button
      type="button"
      aria-current={today ? "date" : undefined}
      aria-label={today ? `${label}, today` : label}
      aria-pressed={selected}
      className={dayCellVariants({ outsideMonth, selected, today })}
      onClick={() => onSelect(date)}
    >
      {date.getDate()}
    </button>
  );
}

/** A week as one button: hovering or picking it fills the whole row. */
function WeekRow({
  days,
  visibleMonth,
  selectedWeek,
  thisWeek,
  today,
  onSelect,
}: {
  days: Date[];
  visibleMonth: Date;
  selectedWeek: Date;
  thisWeek: Date;
  today: Date;
  onSelect: (weekStart: Date) => void;
}) {
  const [monday] = days;
  if (!monday) return null;
  const isThisWeek = isSameDay(monday, thisWeek);
  const selected = isSameDay(monday, selectedWeek);
  const label = `Week of ${formatWeek(monday, today)}`;

  return (
    <button
      type="button"
      aria-current={isThisWeek ? "date" : undefined}
      aria-label={isThisWeek ? `${label}, this week` : label}
      aria-pressed={selected}
      disabled={monday > thisWeek}
      className={weekRowVariants({ selected })}
      onClick={() => onSelect(monday)}
    >
      {days.map((date) => (
        <span
          key={localDayKey(date)}
          aria-hidden="true"
          className={weekDayVariants({
            today: isSameDay(date, today),
            outsideMonth: date.getMonth() !== visibleMonth.getMonth(),
          })}
        >
          {date.getDate()}
        </span>
      ))}
    </button>
  );
}

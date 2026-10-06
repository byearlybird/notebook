import { CalendarDotIcon, CaretLeftIcon, CaretRightIcon } from "@phosphor-icons/react";
import { Button } from "@studio/ui";
import { addMonths, isSameDay, localDayKey, monthGrid, startOfMonth } from "@studio/utils";
import { cva } from "class-variance-authority";
import { useMemo, useState } from "react";

const weekdayInitials = ["S", "M", "T", "W", "T", "F", "S"] as const;

const dayCellVariants = cva(
  "relative size-8 rounded-content text-caption transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring",
  {
    variants: {
      selected: {
        true: "bg-accent text-on-fill",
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

export function MonthCalendar({
  selectedDate,
  today,
  onSelectDate,
}: {
  selectedDate: Date;
  today: Date;
  onSelectDate: (date: Date) => void;
}) {
  const selectedKey = localDayKey(selectedDate);
  const [visibleMonth, setVisibleMonth] = useState(() => startOfMonth(selectedDate));
  const [lastSelectedKey, setLastSelectedKey] = useState(selectedKey);

  // Scrolling or choosing a day keeps the calendar on that date's month.
  if (selectedKey !== lastSelectedKey) {
    setLastSelectedKey(selectedKey);
    setVisibleMonth(startOfMonth(selectedDate));
  }

  const grid = useMemo(() => monthGrid(visibleMonth), [visibleMonth]);
  const monthLabel = visibleMonth.toLocaleDateString(undefined, {
    month: "long",
    year: "numeric",
  });

  return (
    <section aria-label="Calendar">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-display text-body font-medium">{monthLabel}</h2>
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
            aria-label="Go to today"
            aria-pressed={isSameDay(selectedDate, today)}
            intent="ghost"
            onClick={() => {
              setVisibleMonth(startOfMonth(today));
              onSelectDate(today);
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
              {week.map((date) => (
                <td key={localDayKey(date)}>
                  <DayCell
                    date={date}
                    outsideMonth={date.getMonth() !== visibleMonth.getMonth()}
                    selected={isSameDay(date, selectedDate)}
                    today={isSameDay(date, today)}
                    onSelect={onSelectDate}
                  />
                </td>
              ))}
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
  const label = date.toLocaleDateString(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  });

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

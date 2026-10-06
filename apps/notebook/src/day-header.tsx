import { addDays, formatCalendarDate, isSameDay } from "@studio/utils";
import type { ReactNode } from "react";

const WEEKDAY = new Intl.DateTimeFormat(undefined, { weekday: "long" });

/**
 * Today, yesterday, and tomorrow get human labels; other days lead with the
 * date and retain the weekday as useful context.
 */
function formatDayHeader(
  date: Date,
  now: Date = new Date(),
): { primary: string; secondary: string } {
  const formattedDate = formatCalendarDate(date, { month: "long", now });
  if (isSameDay(date, now)) return { primary: "Today", secondary: formattedDate };
  if (isSameDay(date, addDays(now, -1))) return { primary: "Yesterday", secondary: formattedDate };
  if (isSameDay(date, addDays(now, 1))) return { primary: "Tomorrow", secondary: formattedDate };

  return { primary: formattedDate, secondary: WEEKDAY.format(date) };
}

export function DayHeader({ date, action }: { date: Date; action?: ReactNode }) {
  const { primary, secondary } = formatDayHeader(date);

  return (
    <header className="sticky top-0 z-10 -mx-2 mb-1 flex items-baseline gap-2 bg-bg px-2 py-2">
      <h2 className="font-display text-heading font-semibold">{primary}</h2>
      <p className="text-caption font-medium text-text-muted">{secondary}</p>
      <span className="h-px flex-1 bg-border" aria-hidden="true" />
      {action ? <span className="shrink-0 self-center">{action}</span> : null}
    </header>
  );
}

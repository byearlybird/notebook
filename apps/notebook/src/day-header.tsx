import { addDays, formatCalendarDate, formatWeekday, isSameDay } from "@studio/utils";
import type { ReactNode } from "react";

type DayLabel = { primary: string; secondary: string | null };

function formatRelativeDay(date: Date, now: Date): string | null {
  if (isSameDay(date, now)) return "Today";
  if (isSameDay(date, addDays(now, -1))) return "Yesterday";
  if (isSameDay(date, addDays(now, 1))) return "Tomorrow";
  return null;
}

/**
 * Today, yesterday, and tomorrow get human labels; other days lead with the
 * date and retain the weekday as useful context. The compact label leaves out
 * the month, which the narrow layout's top bar already shows.
 */
function formatDayHeader(
  date: Date,
  now: Date = new Date(),
): { full: DayLabel; compact: DayLabel } {
  const formattedDate = formatCalendarDate(date, { month: "long", now });
  // Composed by hand: Intl orders weekday-with-day as "12 Monday" in en-US.
  const weekdayAndDay = `${formatWeekday(date)} ${date.getDate()}`;
  const relativeLabel = formatRelativeDay(date, now);
  if (relativeLabel) {
    return {
      full: { primary: relativeLabel, secondary: formattedDate },
      compact: { primary: relativeLabel, secondary: weekdayAndDay },
    };
  }
  return {
    full: { primary: formattedDate, secondary: formatWeekday(date) },
    compact: { primary: weekdayAndDay, secondary: null },
  };
}

export function DayHeader({ date, action }: { date: Date; action?: ReactNode }) {
  const { full, compact } = formatDayHeader(date);

  return (
    <header className="sticky top-0 z-10 -mx-2 mb-1 flex items-baseline gap-2 bg-bg px-2 py-2">
      <h2 className="font-display text-heading font-semibold max-lg:text-subhead">
        <span className="max-lg:hidden">{full.primary}</span>
        <span className="lg:hidden">{compact.primary}</span>
      </h2>
      <p className="text-caption font-medium text-text-muted">
        <span className="max-lg:hidden">{full.secondary}</span>
        <span className="lg:hidden">{compact.secondary}</span>
      </p>
      <span className="h-px flex-1 bg-border" aria-hidden="true" />
      {action ? <span className="shrink-0 self-center">{action}</span> : null}
    </header>
  );
}

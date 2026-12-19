import { formatCalendarDate, formatRelativeDay, formatWeekday } from "@studio/utils";
import type { ReactNode } from "react";
import { SectionHeader } from "../shared/section-header";

type DayLabel = { primary: string; secondary: string | null };

function formatDayHeader(date: Date): { full: DayLabel; compact: DayLabel } {
  const now = new Date();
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
    <SectionHeader
      title={
        <>
          <span className="max-lg:hidden">{full.primary}</span>
          <span className="lg:hidden">{compact.primary}</span>
        </>
      }
      detail={
        <>
          <span className="max-lg:hidden">{full.secondary}</span>
          <span className="lg:hidden">{compact.secondary}</span>
        </>
      }
      action={action}
    />
  );
}

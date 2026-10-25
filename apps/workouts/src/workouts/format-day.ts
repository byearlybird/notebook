import { formatCalendarDate, formatRelativeDay } from "@studio/utils";

/** A day heading: "Today", "Yesterday", or the weekday and date (with the year once it's not this one) */
function formatDay(date: Date, now = new Date()) {
  return (
    formatRelativeDay(date, now) ?? formatCalendarDate(date, { month: "long", weekday: true, now })
  );
}

export { formatDay };

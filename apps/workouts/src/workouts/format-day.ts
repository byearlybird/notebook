import { addDays, formatCalendarDate, isSameDay } from "@studio/utils";

/** A day heading: "Today", "Yesterday", or the weekday and date (with the year once it's not this one) */
function formatDay(date: Date, now = new Date()) {
  if (isSameDay(date, now)) return "Today";
  if (isSameDay(date, addDays(now, -1))) return "Yesterday";
  return formatCalendarDate(date, { month: "long", weekday: true, now });
}

export { formatDay };

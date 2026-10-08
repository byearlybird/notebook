const dateFormatter = new Intl.DateTimeFormat("en-US", {
  dateStyle: "long",
});

const dayFormatter = new Intl.DateTimeFormat("en-US", {
  weekday: "long",
  month: "long",
  day: "numeric",
});

const dayWithYearFormatter = new Intl.DateTimeFormat("en-US", {
  weekday: "long",
  month: "long",
  day: "numeric",
  year: "numeric",
});

function startOfDay(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

/** A day heading: "Today", "Yesterday", or the weekday and date (with the year once it's not this one) */
function formatDay(date: Date, now = new Date()) {
  // Rounded, so a daylight-saving change doesn't knock a day off
  const daysAgo = Math.round(
    (startOfDay(now).getTime() - startOfDay(date).getTime()) / (1000 * 60 * 60 * 24),
  );
  if (daysAgo === 0) return "Today";
  if (daysAgo === 1) return "Yesterday";
  const formatter = date.getFullYear() === now.getFullYear() ? dayFormatter : dayWithYearFormatter;
  return formatter.format(date);
}

export { dateFormatter, formatDay };

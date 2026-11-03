import { absurd, formatCalendarDate, formatRelativeDay, isSameDay } from "@studio/utils";
import { cva } from "class-variance-authority";
import { useEffect, useId, useMemo, useState } from "react";
import { compareEvents, eventsOnDay } from "./calendar-day";
import type { CalendarEvent } from "./calendar-day";
import { useCalendarFeeds } from "./calendar-store";
import type { CalendarWithFeed } from "./calendar-store";

/**
 * The calendars' events on the selected day, read-only, under the month
 * calendar. Nothing shows until a calendar is added in Settings.
 */
export function CalendarEvents({ date, today }: { date: Date; today: Date }) {
  const calendars = useCalendarFeeds();
  // Both the sidebar and the phone sheet can be mounted at once.
  const headingId = useId();
  if (calendars === undefined || calendars.length === 0) return null;

  return (
    // Ruled off from the month above, as Pinned is below
    <section aria-labelledby={headingId} className="mt-5 border-t border-border pt-3">
      <header className="mb-1 flex items-center gap-2 py-2">
        <h2
          id={headingId}
          className="font-display text-caption font-medium text-text-muted uppercase"
        >
          {formatRelativeDay(date, today) ?? formatCalendarDate(date, { now: today })}
        </h2>
        <span className="h-px flex-1 bg-border" aria-hidden="true" />
      </header>
      <EventList calendars={calendars} date={date} isToday={isSameDay(date, today)} />
      <FeedNotes calendars={calendars} />
    </section>
  );
}

/** An event, with the calendar it's from when there are several. */
type ListedEvent = { readonly event: CalendarEvent; readonly calendarName: string | null };

/** Every loaded calendar's events on `date`, merged in one day's order. */
function listedEvents(calendars: readonly CalendarWithFeed[], date: Date): ListedEvent[] {
  const named = calendars.length > 1;
  return calendars
    .flatMap(({ calendar, feed }) =>
      feed.kind === "loaded"
        ? eventsOnDay(feed.occurrences, date).map((event) => ({
            event,
            calendarName: named ? calendar.name : null,
          }))
        : [],
    )
    .sort((a, b) => compareEvents(a.event, b.event));
}

function EventList({
  calendars,
  date,
  isToday,
}: {
  calendars: readonly CalendarWithFeed[];
  date: Date;
  isToday: boolean;
}) {
  const events = useMemo(() => listedEvents(calendars, date), [calendars, date]);
  const nowMs = useMinute(isToday);
  if (events.length === 0) {
    // Nothing loaded yet, or failed: FeedNotes says so instead
    if (!calendars.some(({ feed }) => feed.kind === "loaded")) return null;
    return <p className="text-caption text-text-disabled">Nothing on the calendar.</p>;
  }

  return (
    <ul className="flex flex-col gap-1">
      {events.map(({ event, calendarName }, index) => {
        const progress = isToday ? progressAt(event, nowMs) : "later";
        return (
          // Events have no ID of their own, and the list is read-only and rebuilt whole
          <li key={index} className={eventRow({ progress })}>
            <span className={eventTime({ progress })}>{timeLabel(event)}</span>
            <span className="min-w-0 wrap-anywhere">
              {event.title}
              {calendarName !== null && (
                <span className="text-caption text-text-muted"> · {calendarName}</span>
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** A line for each calendar still loading or that failed, under what has loaded. */
function FeedNotes({ calendars }: { calendars: readonly CalendarWithFeed[] }) {
  const notes = calendars.flatMap(({ calendar, feed }) => {
    switch (feed.kind) {
      case "loaded":
        return [];
      case "loading":
        return [{ id: calendar.id, text: `Loading ${calendar.name}…` }];
      case "failed":
        return [{ id: calendar.id, text: `Couldn't load ${calendar.name}. Settings says why.` }];
      default:
        return absurd(feed);
    }
  });
  if (notes.length === 0) return null;
  return (
    <ul className="mt-1 flex flex-col gap-1">
      {notes.map(({ id, text }) => (
        <li key={id} className="text-caption text-text-disabled">
          {text}
        </li>
      ))}
    </ul>
  );
}

type Progress = "past" | "now" | "later";

const eventRow = cva("flex gap-2 text-label", {
  variants: {
    progress: { past: "text-text-disabled", now: "text-text", later: "text-text" },
  },
});

const eventTime = cva("w-16 shrink-0 text-caption tabular-nums", {
  variants: {
    progress: { past: "text-text-disabled", now: "text-info", later: "text-text-muted" },
  },
});

/** Where today's event stands at `nowMs`. An all-day event is never over until the day is. */
function progressAt(event: CalendarEvent, nowMs: number): Progress {
  switch (event.kind) {
    case "all-day":
      return "later";
    case "ending":
      return event.endMs <= nowMs ? "past" : "now";
    case "timed":
      if (event.endMs <= nowMs) return "past";
      return event.startMs <= nowMs ? "now" : "later";
    default:
      return absurd(event);
  }
}

function timeLabel(event: CalendarEvent): string {
  switch (event.kind) {
    case "all-day":
      return "All day";
    case "ending":
      return `Until ${formatTime(event.endMs)}`;
    case "timed":
      return formatTime(event.startMs);
    default:
      return absurd(event);
  }
}

function formatTime(ms: number): string {
  return new Date(ms).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

/**
 * The time, moving on each minute while `ticking`, so today's events dim as
 * they end. Coming back to today, it can be up to a minute behind.
 */
function useMinute(ticking: boolean): number {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (!ticking) return;
    const interval = window.setInterval(() => setNowMs(Date.now()), 60 * 1000);
    return () => window.clearInterval(interval);
  }, [ticking]);
  return nowMs;
}

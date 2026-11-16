import { CalendarBlankIcon } from "@phosphor-icons/react";
import { DrawerCloseButton, Sheet, useIsDesktop } from "@studio/ui";
import { useToday } from "@studio/app";
import { absurd, formatCalendarDate, isSameDay } from "@studio/utils";
import { cva } from "class-variance-authority";
import { useEffect, useMemo, useState } from "react";
import { eventsOnDay } from "./calendar-day";
import type { CalendarEvent, DayEvent } from "./calendar-day";
import type { CalendarOccurrence } from "./calendar-native";
import { useVisibleCalendars } from "./calendar-store";
import { EventFacts } from "./event-details";

type ListedEvent = DayEvent<CalendarOccurrence>;

/**
 * The device's calendars' events on the selected day, under the month
 * calendar in the desktop sidebar. The month already shows which day, so
 * there's no heading, and a day with nothing on it shows nothing. A row opens
 * the event in a drawer. A narrow screen lists them from `DayEventsButton`.
 */
export function CalendarEvents({ date, today }: { date: Date; today: Date }) {
  const { events, calendarName } = useDayEvents(date);
  const isToday = isSameDay(date, today);
  const nowMs = useMinute(isToday);
  // Kept once the drawer closes, so it doesn't empty as it slides away.
  const [opened, setOpened] = useState<ListedEvent | null>(null);
  const [open, setOpen] = useState(false);
  if (events.length === 0) return null;

  return (
    // Ruled off from the month above.
    <section aria-label="Events" className="mt-5 flex flex-col gap-1 border-t border-border pt-4">
      <ul className="-mx-2 flex flex-col">
        {events.map((listed, index) => {
          const progress = isToday ? progressAt(listed.event, nowMs) : "later";
          return (
            // Occurrences of a repeating event share an ID, and the list is rebuilt whole
            <li key={index}>
              <button
                type="button"
                aria-haspopup="dialog"
                className={eventRow({ progress })}
                onClick={() => {
                  setOpened(listed);
                  setOpen(true);
                }}
              >
                <span className={eventTime({ progress })}>{timeLabel(listed.event)}</span>
                <span className="min-w-0 wrap-anywhere">{listed.event.title}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <Sheet open={open} onOpenChange={setOpen} title={opened?.event.title}>
        <DrawerCloseButton />
        {opened !== null && (
          <EventFacts
            occurrence={opened.occurrence}
            calendarName={calendarName(opened.occurrence)}
          />
        )}
      </Sheet>
    </section>
  );
}

/**
 * Under a day's header on a narrow screen, one of the day's events and how
 * many more there are, opening a drawer with each in full: today's next one,
 * or another day's first. Nothing on a day without any, or on a wide screen,
 * where the sidebar lists them.
 */
export function DayEventsButton({ date }: { date: Date }) {
  // Checked before the day's events are placed, which a wide screen never shows.
  return useIsDesktop() ? null : <DayEventsPreview date={date} />;
}

function DayEventsPreview({ date }: { date: Date }) {
  const today = useToday();
  const { events, calendarName } = useDayEvents(date);
  const isToday = isSameDay(date, today);
  const nowMs = useMinute(isToday);
  const [open, setOpen] = useState(false);
  const [first] = events;
  if (first === undefined) return null;

  const shown = isToday
    ? nextUp(events, first, nowMs)
    : { listed: first, progress: "later" as const };

  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        className="-mx-1 mb-2 flex max-w-full items-center gap-1.5 rounded-control px-1 py-0.5 text-caption font-medium text-text-muted transition-colors hover:bg-surface-hover hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring motion-reduce:transition-none [&>svg]:size-3.5"
        onClick={() => setOpen(true)}
      >
        <CalendarBlankIcon aria-hidden="true" className="shrink-0" />
        <span className={eventTime({ progress: shown.progress, className: "w-auto" })}>
          {timeLabel(shown.listed.event)}
        </span>
        <span
          className={`min-w-0 truncate ${shown.progress === "past" ? "text-text-disabled" : "text-text"}`}
        >
          {shown.listed.event.title}
        </span>
        {events.length > 1 && <span className="shrink-0">· {events.length - 1} more</span>}
      </button>
      <Sheet
        open={open}
        onOpenChange={setOpen}
        title={formatCalendarDate(date, { month: "long", weekday: true, now: today })}
      >
        <ul className="flex flex-col gap-5">
          {events.map(({ event, occurrence }, index) => (
            // Occurrences of a repeating event share an ID, and the list is rebuilt whole
            <li
              key={index}
              className="flex flex-col gap-3 border-t border-border pt-4 first:border-t-0 first:pt-0"
            >
              <h3 className="text-label font-semibold wrap-anywhere">{event.title}</h3>
              <EventFacts occurrence={occurrence} calendarName={calendarName(occurrence)} />
            </li>
          ))}
        </ul>
      </Sheet>
    </>
  );
}

/**
 * Today's event to preview: the timed one under way or next, or else an
 * all-day one, since it lasts all day; once all have ended, the first.
 */
function nextUp(
  events: readonly ListedEvent[],
  first: ListedEvent,
  nowMs: number,
): { listed: ListedEvent; progress: Progress } {
  const ahead = events
    .map((listed) => ({ listed, progress: progressAt(listed.event, nowMs) }))
    .filter(({ progress }) => progress !== "past");
  const timed = ahead.find(({ listed }) => listed.event.kind !== "all-day");
  return timed ?? ahead[0] ?? { listed: first, progress: "past" };
}

/** The day's events from the calendars switched on, and a way to name an event's calendar. */
function useDayEvents(date: Date): {
  events: ListedEvent[];
  calendarName: (occurrence: CalendarOccurrence) => string | null;
} {
  const visible = useVisibleCalendars();
  return useMemo(() => {
    if (visible === null) return { events: [], calendarName: () => null };
    const titles = new Map(visible.calendars.map(({ id, title }) => [id, title]));
    return {
      events: eventsOnDay(visible.occurrences, date),
      calendarName: ({ calendarId }) => titles.get(calendarId) ?? null,
    };
  }, [visible, date]);
}

type Progress = "past" | "now" | "later";

const eventRow = cva(
  "flex w-full gap-2 rounded-control px-2 py-1 text-left text-label transition-colors hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring motion-reduce:transition-none",
  {
    variants: {
      progress: { past: "text-text-disabled", now: "text-text", later: "text-text" },
    },
  },
);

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
 * they end. Read again when ticking starts, since it stood still until then.
 */
function useMinute(ticking: boolean): number {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (!ticking) return;
    const tick = () => setNowMs(Date.now());
    const first = window.setTimeout(tick, 0);
    const interval = window.setInterval(tick, 60 * 1000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(interval);
    };
  }, [ticking]);
  return nowMs;
}

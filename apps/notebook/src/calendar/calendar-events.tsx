import { CalendarBlankIcon, NotePencilIcon } from "@phosphor-icons/react";
import { Button, Sheet, SheetCloseButton, SheetHeader, SheetPopup } from "@byearlybird/ui";
import { useToday } from "@studio/app";
import { absurd, formatCalendarDate, isSameDay } from "@studio/utils";
import { cva } from "class-variance-authority";
import { useEffect, useMemo, useState } from "react";
import { QuietButton } from "../shared/quiet-button";
import { eventsOnDay } from "../libs/calendar/calendar-day";
import type { CalendarEvent, DayEvent } from "../libs/calendar/calendar-day";
import type { CalendarOccurrence } from "../libs/calendar/calendar-event";
import { useVisibleCalendars } from "./calendar-store";
import { EventFacts } from "./event-details";

type ListedEvent = DayEvent<CalendarOccurrence>;

export function CalendarEvents({
  date,
  today,
  onAddToNotes,
}: {
  date: Date;
  today: Date;
  onAddToNotes: (title: string) => void;
}) {
  const { events, calendarName } = useDayEvents(date);
  const isToday = isSameDay(date, today);
  const nowMs = useMinute(isToday);
  // Kept once the sheet closes, so it doesn't empty as it slides away.
  const [opened, setOpened] = useState<ListedEvent | null>(null);
  const [open, setOpen] = useState(false);
  if (events.length === 0) return null;

  return (
    <section aria-label="Events" className="mt-5 flex flex-col gap-1 border-t border-border pt-4">
      <ul className="-mx-2 flex flex-col">
        {events.map((listed, index) => {
          const progress = isToday ? progressAt(listed.event, nowMs) : "later";
          return (
            // Occurrences of a repeating event share an ID, and the list is rebuilt whole
            <li key={index} className="group flex items-start gap-1">
              <QuietButton
                aria-haspopup="dialog"
                className={eventRow({ progress })}
                onClick={() => {
                  setOpened(listed);
                  setOpen(true);
                }}
              >
                <span className={eventTime({ progress })}>{timeLabel(listed.event)}</span>
                <span className="min-w-0 wrap-anywhere">{listed.event.title}</span>
              </QuietButton>
              <AddToNotesButton
                className="-my-1.5 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                onClick={() => onAddToNotes(listed.event.title)}
              />
            </li>
          );
        })}
      </ul>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetPopup>
          <SheetHeader title={opened?.event.title} />
          <SheetCloseButton />
          {opened !== null && (
            <EventFacts
              occurrence={opened.occurrence}
              calendarName={calendarName(opened.occurrence)}
            />
          )}
        </SheetPopup>
      </Sheet>
    </section>
  );
}

export function DayEventsButton({
  date,
  onAddToNotes,
}: {
  date: Date;
  onAddToNotes: (title: string) => void;
}) {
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
      <QuietButton
        aria-haspopup="dialog"
        className="-mx-2 mb-2 flex max-w-full items-center gap-1.5 text-caption font-medium text-text-muted hover:text-text [&>svg]:size-3.5"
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
      </QuietButton>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetPopup>
          <SheetHeader
            title={formatCalendarDate(date, { month: "long", weekday: true, now: today })}
          />
          <ul className="flex flex-col gap-5">
            {events.map(({ event, occurrence }, index) => (
              <li
                key={index}
                className="flex flex-col gap-3 border-t border-border pt-4 first:border-t-0 first:pt-0"
              >
                <div className="flex items-start gap-2">
                  <h3 className="min-w-0 flex-1 text-label font-semibold wrap-anywhere">
                    {event.title}
                  </h3>
                  <AddToNotesButton
                    className="-my-1.5"
                    onClick={() => {
                      setOpen(false);
                      onAddToNotes(event.title);
                    }}
                  />
                </div>
                <EventFacts occurrence={occurrence} calendarName={calendarName(occurrence)} />
              </li>
            ))}
          </ul>
        </SheetPopup>
      </Sheet>
    </>
  );
}

function AddToNotesButton({ className, onClick }: { className?: string; onClick: () => void }) {
  return (
    <Button
      intent="ghost"
      size="icon-sm"
      aria-label="Add to notes"
      title="Add to notes"
      className={className}
      onClick={onClick}
    >
      <NotePencilIcon aria-hidden="true" />
    </Button>
  );
}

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

const eventRow = cva("flex min-w-0 flex-1 gap-2 text-label", {
  variants: {
    progress: { past: "text-text-disabled", now: "text-text", later: "text-text" },
  },
});

const eventTime = cva("w-16 shrink-0 text-caption tabular-nums", {
  variants: {
    progress: { past: "text-text-disabled", now: "text-info", later: "text-text-muted" },
  },
});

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

function useMinute(ticking: boolean): number {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (!ticking) return;
    const tick = () => setNowMs(Date.now());
    // Catches up after standing still while not ticking
    const first = window.setTimeout(tick, 0);
    const interval = window.setInterval(tick, 60 * 1000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(interval);
    };
  }, [ticking]);
  return nowMs;
}

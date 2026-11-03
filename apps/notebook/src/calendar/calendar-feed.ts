import { Err, Ok } from "@studio/utils";
import type { ParseError, Result } from "@studio/utils";
import ICAL from "ical.js";
import { overlaps } from "./calendar-day";
import type { Occurrence } from "./calendar-day";

/**
 * A calendar's events, read from its feed. Events that happen once are read
 * whole; recurring ones are expanded on request, since the cost of expanding
 * one grows with how long it has run. Each recurring event carries its
 * occurrences that were moved or cancelled.
 */
export type Calendar = {
  readonly once: readonly Occurrence[];
  readonly recurring: readonly ICAL.Event[];
};

/**
 * An iCalendar feed's events. An event whose dates can't be read is left out
 * rather than refusing the feed, as is a cancelled one. A moved or cancelled
 * occurrence whose recurring event isn't in the feed stands on its own.
 */
export function parseCalendar(text: string): Result<Calendar, ParseError> {
  let root: ICAL.Component;
  try {
    root = new ICAL.Component(ICAL.parse(text));
  } catch {
    return Err({ kind: "invalid", label: "calendar" });
  }
  if (root.name !== "vcalendar") return Err({ kind: "invalid", label: "calendar" });

  const once: ICAL.Event[] = [];
  const recurringByUid = new Map<string, ICAL.Event>();
  const exceptions: ICAL.Event[] = [];
  for (const component of root.getAllSubcomponents("vevent")) {
    const event = readableEvent(component);
    if (event === null) continue;
    if (event.isRecurrenceException()) exceptions.push(event);
    else if (event.isRecurring()) recurringByUid.set(event.uid, event);
    else once.push(event);
  }
  // Related once every recurring event is known: a feed can list a moved
  // occurrence before the event it belongs to.
  for (const exception of exceptions) {
    const recurring = recurringByUid.get(exception.uid);
    if (recurring) recurring.relateException(exception);
    else once.push(exception);
  }
  return Ok({
    once: once.flatMap((event) => occurrenceOf(event, event.startDate, event.endDate) ?? []),
    recurring: [...recurringByUid.values()],
  });
}

/** The event, with its dates read now so a malformed one can't fail later, or null. */
function readableEvent(component: ICAL.Component): ICAL.Event | null {
  if (!component.hasProperty("dtstart")) return null;
  try {
    // Without `exceptions`, the constructor scans every event in the feed for
    // moved occurrences and, unless strict, relates other events' too.
    // parseCalendar relates them by UID instead.
    const event = new ICAL.Event(component, { strictExceptions: true, exceptions: [] });
    event.startDate.toJSDate();
    event.endDate.toJSDate();
    return event;
  } catch {
    return null;
  }
}

/** An occurrence of `item` between the times given, or null if it was cancelled. */
function occurrenceOf(item: ICAL.Event, start: ICAL.Time, end: ICAL.Time): Occurrence | null {
  if (item.component.getFirstPropertyValue("status") === "CANCELLED") return null;
  // ical.js types the summary as a string, but it is null when the event has none.
  const summary: unknown = item.summary;
  return {
    title: (typeof summary === "string" && summary.trim()) || "Untitled event",
    allDay: start.isDate,
    startMs: start.toJSDate().getTime(),
    endMs: end.toJSDate().getTime(),
  };
}

/**
 * Every occurrence in `[fromMs, toMs)`, recurring events expanded. Each one
 * is stepped through from its first occurrence, at some tens of microseconds
 * a step, so call it off the main thread.
 */
export function occurrencesBetween(calendar: Calendar, fromMs: number, toMs: number): Occurrence[] {
  const between = calendar.once.filter((occurrence) => overlaps(occurrence, fromMs, toMs));
  for (const event of calendar.recurring) {
    const expansion = event.iterator();
    // `next` is the time an occurrence was due, before any move, so expansion
    // runs on to the latest moved occurrence's due time: one moved into the
    // range from a later time is still found.
    const stopMs = Math.max(toMs, latestMovedDueMs(event) + 1);
    for (
      let next: ICAL.Time | undefined = expansion.next();
      next !== undefined && next.toJSDate().getTime() < stopMs;
      next = expansion.next()
    ) {
      const { item, startDate, endDate } = event.getOccurrenceDetails(next);
      const occurrence = occurrenceOf(item, startDate, endDate);
      if (occurrence && overlaps(occurrence, fromMs, toMs)) between.push(occurrence);
    }
  }
  return between;
}

/** When the latest of a recurring event's moved occurrences was due, or -Infinity if none moved. */
function latestMovedDueMs(event: ICAL.Event): number {
  // ical.js types `exceptions` as an array, but it is an object keyed by
  // RECURRENCE-ID, so it is read with Object.values, which suits either.
  let latestMs = -Infinity;
  for (const exception of Object.values(event.exceptions)) {
    latestMs = Math.max(latestMs, exception.recurrenceId.toJSDate().getTime());
  }
  return latestMs;
}

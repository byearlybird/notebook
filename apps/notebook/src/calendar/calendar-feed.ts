import ICAL from "ical.js";
import { overlaps } from "./calendar-day";
import type { Attendee, AttendeeStatus, CalendarOccurrence, EventDetails } from "./calendar-event";
import { eventLink } from "./calendar-event";

/**
 * Recurring events are expanded on request, since the cost of expanding one grows with how long it
 * has run.
 */
export type ParsedCalendar = {
  readonly once: readonly CalendarOccurrence[];
  readonly recurring: readonly ICAL.Event[];
  readonly context: ReadContext;
};

export type ReadContext = {
  readonly calendarId: string;
  readonly addresses: readonly string[];
};

/** A moved occurrence whose recurring event isn't there stands on its own. */
export function parseCalendar(texts: readonly string[], context: ReadContext): ParsedCalendar {
  const once: ICAL.Event[] = [];
  const recurringByUid = new Map<string, ICAL.Event>();
  const exceptions: ICAL.Event[] = [];
  for (const text of texts) {
    let root: ICAL.Component;
    try {
      root = new ICAL.Component(ICAL.parse(text));
    } catch {
      continue;
    }
    if (root.name !== "vcalendar") continue;
    for (const component of root.getAllSubcomponents("vevent")) {
      const event = readableEvent(component);
      if (event === null) continue;
      if (event.isRecurrenceException()) exceptions.push(event);
      else if (event.isRecurring()) recurringByUid.set(event.uid, event);
      else once.push(event);
    }
  }
  // Related once every recurring event is known: a text can list a moved
  // occurrence before the event it belongs to.
  for (const exception of exceptions) {
    const recurring = recurringByUid.get(exception.uid);
    if (recurring) recurring.relateException(exception);
    else once.push(exception);
  }
  return {
    once: once.flatMap(
      (event) => occurrenceOf(event, event.startDate, event.endDate, context) ?? [],
    ),
    recurring: [...recurringByUid.values()],
    context,
  };
}

/** Dates are read now so a malformed one can't fail later. */
function readableEvent(component: ICAL.Component): ICAL.Event | null {
  if (!component.hasProperty("dtstart")) return null;
  try {
    // Without `exceptions`, the constructor scans every event in the text for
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

function occurrenceOf(
  item: ICAL.Event,
  start: ICAL.Time,
  end: ICAL.Time,
  context: ReadContext,
): CalendarOccurrence | null {
  if (item.component.getFirstPropertyValue("status") === "CANCELLED") return null;
  // ical.js types the summary as a string, but it is null when the event has none.
  const summary: unknown = item.summary;
  return {
    calendarId: context.calendarId,
    title: (typeof summary === "string" && summary.trim()) || "Untitled event",
    allDay: start.isDate,
    startMs: start.toJSDate().getTime(),
    endMs: end.toJSDate().getTime(),
    details: detailsOf(item, context),
  };
}

function detailsOf(item: ICAL.Event, { addresses }: ReadContext): EventDetails {
  const location = text(item.component.getFirstPropertyValue("location"));
  const url = text(item.component.getFirstPropertyValue("url"));
  const notes = text(item.component.getFirstPropertyValue("description"));
  const link = eventLink(url, location, notes);
  const own = new Set(addresses.map(normalAddress));
  const attendees = item.component.getAllProperties("attendee").map((property): Attendee => {
    const address = text(property.getFirstValue()) ?? "";
    const name = text(property.getParameter("cn"));
    return {
      name: name ?? address.replace(/^mailto:/i, ""),
      status: attendeeStatus(property.getParameter("partstat")),
      isCurrentUser: own.has(normalAddress(address)),
    };
  });
  return {
    location: location === null || location === link ? null : location,
    link,
    attendees,
  };
}

const normalAddress = (address: string) =>
  address
    .trim()
    .toLowerCase()
    .replace(/^mailto:/, "");

function attendeeStatus(partstat: unknown): AttendeeStatus {
  switch (typeof partstat === "string" ? partstat.toUpperCase() : null) {
    case "ACCEPTED":
      return "accepted";
    case "DECLINED":
      return "declined";
    case "TENTATIVE":
      return "tentative";
    case "NEEDS-ACTION":
      return "pending";
    default:
      return "unknown";
  }
}

function text(value: unknown): string | null {
  return typeof value === "string" ? value.trim() || null : null;
}

/**
 * Steps through each recurring event from its first occurrence, at some tens of microseconds a
 * step, so call it off the main thread.
 */
export function occurrencesBetween(
  calendar: ParsedCalendar,
  fromMs: number,
  toMs: number,
): CalendarOccurrence[] {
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
      const occurrence = occurrenceOf(item, startDate, endDate, calendar.context);
      if (occurrence && overlaps(occurrence, fromMs, toMs)) between.push(occurrence);
    }
  }
  return between;
}

function latestMovedDueMs(event: ICAL.Event): number {
  // ical.js types `exceptions` as an array, but it is an object keyed by
  // RECURRENCE-ID, so it is read with Object.values, which suits either.
  let latestMs = -Infinity;
  for (const exception of Object.values(event.exceptions)) {
    latestMs = Math.max(latestMs, exception.recurrenceId.toJSDate().getTime());
  }
  return latestMs;
}

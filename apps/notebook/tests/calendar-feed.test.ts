import { expect, test } from "vite-plus/test";
import { addDays } from "@studio/utils";
import { eventsOnDay } from "../src/calendar/calendar-day";
import type { CalendarEvent } from "../src/calendar/calendar-day";
import { occurrencesBetween, parseCalendar } from "../src/calendar/calendar-feed";
import type { ParsedCalendar } from "../src/calendar/calendar-feed";

const CONTEXT = {
  calendarId: "https://caldav.example.com/home/",
  addresses: ["mailto:me@example.com"],
};

/** The iCalendar text of the given VEVENT bodies, plus any other components. */
function ics(events: string[], extra: string[] = []): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Test//EN",
    ...extra,
    ...events.map(
      (body) => `BEGIN:VEVENT\r\n${body.trim().replaceAll("\n", "\r\n")}\r\nEND:VEVENT`,
    ),
    "END:VCALENDAR",
  ];
  return lines.join("\r\n");
}

/** A calendar of the given VEVENT bodies, as one text. */
function feed(events: string[], extra: string[] = []): ParsedCalendar {
  return parseCalendar([ics(events, extra)], CONTEXT);
}

/** The events on the local day `day` falls on, as the sidebar reads them. */
function on(calendar: ParsedCalendar, day: Date): CalendarEvent[] {
  const dayStart = new Date(day.getFullYear(), day.getMonth(), day.getDate());
  const occurrences = occurrencesBetween(
    calendar,
    dayStart.getTime(),
    addDays(dayStart, 1).getTime(),
  );
  return eventsOnDay(occurrences, day).map(({ event }) => event);
}

/** Titles on a day, in order. */
const titlesOn = (calendar: ParsedCalendar, day: Date) =>
  on(calendar, day).map((event) => event.title);

/** The local day an instant falls on, so expectations hold in any time zone the tests run in. */
const dayOf = (ms: number) => new Date(ms);

test("an all-day event shows on each day it covers, its end date exclusive", () => {
  const calendar = feed([
    `
UID:trip
SUMMARY:Lisbon
DTSTART;VALUE=DATE:20261026
DTEND;VALUE=DATE:20261029
`,
    `
UID:bins
SUMMARY:Recycling pickup
DTSTART;VALUE=DATE:20261027
`,
  ]);
  expect(titlesOn(calendar, new Date(2026, 9, 25))).toEqual([]);
  expect(titlesOn(calendar, new Date(2026, 9, 26))).toEqual(["Lisbon"]);
  expect(on(calendar, new Date(2026, 9, 27))).toEqual([
    { kind: "all-day", title: "Lisbon" },
    { kind: "all-day", title: "Recycling pickup" },
  ]);
  expect(titlesOn(calendar, new Date(2026, 9, 28))).toEqual(["Lisbon"]);
  expect(titlesOn(calendar, new Date(2026, 9, 29))).toEqual([]);
});

test("a time in a named zone is read with the feed's own definition of the zone", () => {
  const calendar = feed(
    [
      `
UID:dentist
SUMMARY:Dentist
DTSTART;TZID=America/New_York:20261027T090000
DTEND;TZID=America/New_York:20261027T094500
`,
    ],
    [
      "BEGIN:VTIMEZONE",
      "TZID:America/New_York",
      "BEGIN:DAYLIGHT",
      "TZOFFSETFROM:-0500",
      "TZOFFSETTO:-0400",
      "DTSTART:19700308T020000",
      "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU",
      "END:DAYLIGHT",
      "BEGIN:STANDARD",
      "TZOFFSETFROM:-0400",
      "TZOFFSETTO:-0500",
      "DTSTART:19701101T020000",
      "RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU",
      "END:STANDARD",
      "END:VTIMEZONE",
    ],
  );
  // 9am in New York is 1pm UTC until the clocks change on November 1st.
  const startMs = Date.UTC(2026, 9, 27, 13, 0);
  expect(on(calendar, dayOf(startMs))).toEqual([
    { kind: "timed", title: "Dentist", startMs, endMs: Date.UTC(2026, 9, 27, 13, 45) },
  ]);
});

test("a recurring event leaves out skipped and cancelled occurrences and shows moved ones where they went", () => {
  const weekly = Date.UTC(2026, 9, 5, 15, 0);
  const week = 7 * 24 * 60 * 60 * 1000;
  const calendar = feed([
    `
UID:planning
SUMMARY:Weekly planning
DTSTART:20261005T150000Z
DTEND:20261005T153000Z
RRULE:FREQ=WEEKLY;COUNT=6
EXDATE:20261012T150000Z
`,
    `
UID:planning
RECURRENCE-ID:20261019T150000Z
SUMMARY:Weekly planning (moved)
DTSTART:20261019T170000Z
DTEND:20261019T173000Z
`,
    `
UID:planning
RECURRENCE-ID:20261026T150000Z
SUMMARY:Weekly planning
STATUS:CANCELLED
DTSTART:20261026T150000Z
DTEND:20261026T153000Z
`,
  ]);
  expect(on(calendar, dayOf(weekly))).toEqual([
    { kind: "timed", title: "Weekly planning", startMs: weekly, endMs: weekly + 30 * 60_000 },
  ]);
  expect(titlesOn(calendar, dayOf(weekly + week))).toEqual([]);
  const moved = Date.UTC(2026, 9, 19, 17, 0);
  expect(on(calendar, dayOf(moved))).toEqual([
    { kind: "timed", title: "Weekly planning (moved)", startMs: moved, endMs: moved + 30 * 60_000 },
  ]);
  expect(titlesOn(calendar, dayOf(weekly + 3 * week))).toEqual([]);
  expect(titlesOn(calendar, dayOf(weekly + 5 * week))).toEqual(["Weekly planning"]);
  // COUNT=6 ends it after the sixth week.
  expect(titlesOn(calendar, dayOf(weekly + 6 * week))).toEqual([]);
});

test("an occurrence moved to the day before shows on that day, and not on the day it was due", () => {
  const calendar = feed([
    `
UID:sync
SUMMARY:Team sync
DTSTART:20261006T150000Z
DTEND:20261006T153000Z
RRULE:FREQ=WEEKLY;COUNT=4
`,
    `
UID:sync
RECURRENCE-ID:20261013T150000Z
SUMMARY:Team sync (moved)
DTSTART:20261012T150000Z
DTEND:20261012T153000Z
`,
  ]);
  expect(titlesOn(calendar, dayOf(Date.UTC(2026, 9, 12, 15)))).toEqual(["Team sync (moved)"]);
  expect(titlesOn(calendar, dayOf(Date.UTC(2026, 9, 13, 15)))).toEqual([]);
});

test("a moved occurrence stays with its own event when another moves at the same time", () => {
  const calendar = feed([
    `
UID:yoga
SUMMARY:Yoga
DTSTART:20261005T070000Z
DTEND:20261005T080000Z
RRULE:FREQ=WEEKLY;COUNT=3
`,
    `
UID:standup
SUMMARY:Standup
DTSTART:20261005T070000Z
DTEND:20261005T071500Z
RRULE:FREQ=WEEKLY;COUNT=3
`,
    `
UID:yoga
RECURRENCE-ID:20261012T070000Z
SUMMARY:Yoga, late class
DTSTART:20261012T090000Z
DTEND:20261012T100000Z
`,
  ]);
  const due = Date.UTC(2026, 9, 12, 7, 0);
  const moved = Date.UTC(2026, 9, 12, 9, 0);
  const titles = [...on(calendar, dayOf(due)), ...on(calendar, dayOf(moved))].map((e) => e.title);
  expect(new Set(titles)).toEqual(new Set(["Standup", "Yoga, late class"]));
});

test("an event past midnight ends on the next day, and one spanning a whole day counts as all-day there", () => {
  const calendar = feed([
    `
UID:late
SUMMARY:Late show
DTSTART:20261027T230000
DTEND:20261028T010000
`,
    `
UID:retreat
SUMMARY:Retreat
DTSTART:20261026T180000
DTEND:20261028T120000
`,
    `
UID:lunch
SUMMARY:Lunch
DTSTART:20261028T120000
DTEND:20261028T130000
`,
  ]);
  expect(on(calendar, new Date(2026, 9, 27))).toEqual([
    { kind: "all-day", title: "Retreat" },
    {
      kind: "timed",
      title: "Late show",
      startMs: new Date(2026, 9, 27, 23).getTime(),
      endMs: new Date(2026, 9, 28, 1).getTime(),
    },
  ]);
  expect(on(calendar, new Date(2026, 9, 28))).toEqual([
    { kind: "ending", title: "Late show", endMs: new Date(2026, 9, 28, 1).getTime() },
    { kind: "ending", title: "Retreat", endMs: new Date(2026, 9, 28, 12).getTime() },
    {
      kind: "timed",
      title: "Lunch",
      startMs: new Date(2026, 9, 28, 12).getTime(),
      endMs: new Date(2026, 9, 28, 13).getTime(),
    },
  ]);
});

test("an event without a title is named, and one with unreadable dates is left out", () => {
  const calendar = feed([
    `
UID:blank
DTSTART:20261027T100000
DTEND:20261027T110000
`,
    `
UID:broken
SUMMARY:Broken
DTSTART:2026-10-27
`,
  ]);
  expect(titlesOn(calendar, new Date(2026, 9, 27))).toEqual(["Untitled event"]);
});

test("a moved occurrence in a text of its own, as CalDAV may send it, stays with its event", () => {
  const calendar = parseCalendar(
    [
      ics([
        `
UID:sync
SUMMARY:Team sync
DTSTART:20261006T150000Z
DTEND:20261006T153000Z
RRULE:FREQ=WEEKLY;COUNT=4
`,
      ]),
      ics([
        `
UID:sync
RECURRENCE-ID:20261013T150000Z
SUMMARY:Team sync (moved)
DTSTART:20261012T150000Z
DTEND:20261012T153000Z
`,
      ]),
    ],
    CONTEXT,
  );
  expect(titlesOn(calendar, dayOf(Date.UTC(2026, 9, 12, 15)))).toEqual(["Team sync (moved)"]);
  expect(titlesOn(calendar, dayOf(Date.UTC(2026, 9, 13, 15)))).toEqual([]);
});

test("a text that isn't iCalendar is left out, and the rest still read", () => {
  const calendar = parseCalendar(
    [
      "",
      "<!doctype html><p>Sign in</p>",
      "BEGIN:VCARD\r\nEND:VCARD\r\n",
      ics(["UID:lunch\nSUMMARY:Lunch\nDTSTART:20261028T120000\nDTEND:20261028T130000"]),
    ],
    CONTEXT,
  );
  expect(titlesOn(calendar, new Date(2026, 9, 28))).toEqual(["Lunch"]);
});

test("an occurrence carries its calendar, place, call link and attendees, the user marked", () => {
  const calendar = feed([
    `
UID:review
SUMMARY:Design review
DTSTART:20261028T150000Z
DTEND:20261028T160000Z
LOCATION:Room 4
DESCRIPTION:Agenda: https://linear.app/x\\nJoin: https://acme.zoom.us/j/7
ATTENDEE;CN=Ada Lovelace;PARTSTAT=ACCEPTED:mailto:ada@example.com
ATTENDEE;PARTSTAT=NEEDS-ACTION:mailto:Me@Example.com
ATTENDEE;CN=Grace;PARTSTAT=DECLINED:mailto:grace@example.com
ATTENDEE:mailto:sam@example.com
`,
  ]);
  const startMs = Date.UTC(2026, 9, 28, 15);
  const [occurrence] = occurrencesBetween(calendar, startMs, startMs + 1);
  expect(occurrence?.calendarId).toBe(CONTEXT.calendarId);
  expect(occurrence?.details).toEqual({
    location: "Room 4",
    link: "https://acme.zoom.us/j/7",
    attendees: [
      { name: "Ada Lovelace", status: "accepted", isCurrentUser: false },
      { name: "Me@Example.com", status: "pending", isCurrentUser: true },
      { name: "Grace", status: "declined", isCurrentUser: false },
      { name: "sam@example.com", status: "unknown", isCurrentUser: false },
    ],
  });
});

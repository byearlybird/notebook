import { expect, test } from "vite-plus/test";
import { eventsOnDay } from "../src/calendar/calendar-day";
import type { Occurrence } from "../src/calendar/calendar-day";
import { allDayEndMs, eventLink } from "../src/calendar/calendar-native";

// Dates are built in local time, so expectations hold in any time zone the tests run in.

/** An all-day event as EventKit gives it: from local midnight to 23:59:59 on its last day. */
function allDay(title: string, first: Date, last: Date): Occurrence {
  const endMs = new Date(last.getFullYear(), last.getMonth(), last.getDate(), 23, 59, 59).getTime();
  return { title, allDay: true, startMs: first.getTime(), endMs: allDayEndMs(endMs) };
}

function timed(title: string, start: Date, end: Date): Occurrence {
  return { title, allDay: false, startMs: start.getTime(), endMs: end.getTime() };
}

const eventsOn = (occurrences: Occurrence[], day: Date) =>
  eventsOnDay(occurrences, day).map(({ event }) => event);

const titlesOn = (occurrences: Occurrence[], day: Date) =>
  eventsOn(occurrences, day).map((event) => event.title);

test("an all-day event shows on each day it covers, and not the day after its last", () => {
  const occurrences = [
    allDay("Lisbon", new Date(2026, 9, 26), new Date(2026, 9, 28)),
    allDay("Recycling pickup", new Date(2026, 9, 27), new Date(2026, 9, 27)),
  ];
  expect(titlesOn(occurrences, new Date(2026, 9, 25))).toEqual([]);
  expect(titlesOn(occurrences, new Date(2026, 9, 26))).toEqual(["Lisbon"]);
  expect(eventsOn(occurrences, new Date(2026, 9, 27))).toEqual([
    { kind: "all-day", title: "Lisbon" },
    { kind: "all-day", title: "Recycling pickup" },
  ]);
  expect(titlesOn(occurrences, new Date(2026, 9, 28))).toEqual(["Lisbon"]);
  expect(titlesOn(occurrences, new Date(2026, 9, 29))).toEqual([]);
});

test("an all-day end already at midnight is kept", () => {
  const midnightMs = new Date(2026, 9, 28).getTime();
  expect(allDayEndMs(midnightMs)).toBe(midnightMs);
});

test("an all-day event across the end of daylight saving time ends at the local midnight after it", () => {
  // Most zones that observe it leave daylight saving time between late October and early November.
  const event = allDay("Half term", new Date(2026, 9, 24), new Date(2026, 10, 1));
  expect(event.endMs).toBe(new Date(2026, 10, 2).getTime());
});

test("an event past midnight ends on the next day, and one spanning a whole day counts as all-day there", () => {
  const occurrences = [
    timed("Late show", new Date(2026, 9, 27, 23), new Date(2026, 9, 28, 1)),
    timed("Retreat", new Date(2026, 9, 26, 18), new Date(2026, 9, 28, 12)),
    timed("Lunch", new Date(2026, 9, 28, 12), new Date(2026, 9, 28, 13)),
  ];
  expect(eventsOn(occurrences, new Date(2026, 9, 27))).toEqual([
    { kind: "all-day", title: "Retreat" },
    {
      kind: "timed",
      title: "Late show",
      startMs: new Date(2026, 9, 27, 23).getTime(),
      endMs: new Date(2026, 9, 28, 1).getTime(),
    },
  ]);
  expect(eventsOn(occurrences, new Date(2026, 9, 28))).toEqual([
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

test("an event's link is the first video-call address in its URL, location or notes", () => {
  expect(eventLink("https://meet.google.com/abc", "Room 4", null)).toBe(
    "https://meet.google.com/abc",
  );
  // A URL that isn't a call, such as an app's own or a tool's page, gives way to the notes'
  expect(eventLink("x-apple-eventkit://123", null, "Join at https://zoom.us/j/42.")).toBe(
    "https://zoom.us/j/42",
  );
  expect(
    eventLink(
      "https://acme.latticehq.com/1on1",
      null,
      "Agenda: https://linear.app/x then https://acme.zoom.us/j/7",
    ),
  ).toBe("https://acme.zoom.us/j/7");
  expect(eventLink(null, "Room 4 (https://teams.microsoft.com/l/1)", null)).toBe(
    "https://teams.microsoft.com/l/1",
  );
  expect(eventLink(null, null, "Dial in: <https://zoom.us/j/7?pwd=a>")).toBe(
    "https://zoom.us/j/7?pwd=a",
  );
  expect(eventLink("https://facetime.apple.com/join#v=1&p=abc", null, null)).toBe(
    "https://facetime.apple.com/join#v=1&p=abc",
  );
  // A look-alike host isn't the service
  expect(eventLink(null, null, "https://notzoom.us/j/1")).toBe(null);
  expect(eventLink("https://linear.app/team", "Room 4", "No call")).toBe(null);
});

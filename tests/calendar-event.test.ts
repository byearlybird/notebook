import { expect, test } from "bun:test";
import { eventLink } from "../src/libs/calendar/calendar-event";

test("an event's link is the first video-call address in its URL, location or notes", () => {
  expect(eventLink("https://meet.google.com/abc", "Room 4", null)).toBe(
    "https://meet.google.com/abc",
  );
  expect(
    eventLink("https://calendar.example.com/e/123", null, "Join at https://zoom.us/j/42."),
  ).toBe("https://zoom.us/j/42");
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
  expect(eventLink(null, null, "https://notzoom.us/j/1")).toBe(null);
  expect(eventLink("https://linear.app/team", "Room 4", "No call")).toBe(null);
});

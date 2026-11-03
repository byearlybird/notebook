import { expect, test } from "vite-plus/test";
import { isCalendar } from "../src/calendar";

test("an iCalendar file is a calendar, with or without a byte order mark", () => {
  expect(isCalendar("BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n")).toBe(true);
  expect(isCalendar("﻿BEGIN:VCALENDAR\nVERSION:2.0\nEND:VCALENDAR\n")).toBe(true);
  expect(isCalendar("begin:vcalendar\r\nEND:VCALENDAR\r\n")).toBe(true);
});

test("anything else is refused, so the route can't pass other files along", () => {
  for (const text of [
    "",
    "<!doctype html><html><body>Sign in</body></html>",
    '{"BEGIN":"VCALENDAR"}',
    "BEGIN:VCARD\r\nEND:VCARD\r\n",
    "<p>BEGIN:VCALENDAR\r\n</p>",
  ]) {
    expect(isCalendar(text)).toBe(false);
  }
});

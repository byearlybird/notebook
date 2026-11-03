import { orThrow } from "@studio/utils";
import { expect, test } from "vite-plus/test";
import { exportNotebook } from "../src/backup/backup-actions";
import { parseCalendarLink, parseCalendarName } from "../src/calendars/calendar-schema";
import { openTestNotebook } from "../src/testing";

test("a calendar link is kept as https, from a webcal link too", () => {
  expect(parseCalendarLink(" https://calendar.example.com/private/abc/basic.ics ")).toEqual({
    ok: true,
    value: "https://calendar.example.com/private/abc/basic.ics",
  });
  expect(parseCalendarLink("webcal://p01-caldav.icloud.com/published/2/abc")).toEqual({
    ok: true,
    value: "https://p01-caldav.icloud.com/published/2/abc",
  });
  for (const input of ["", "calendar", "http://example.com/basic.ics", "file:///calendar.ics"]) {
    expect(parseCalendarLink(input).ok).toBe(false);
  }
});

test("a calendar's name is trimmed, and can't be blank or run long", () => {
  expect(parseCalendarName("  Work ")).toEqual({ ok: true, value: "Work" });
  expect(parseCalendarName("   ").ok).toBe(false);
  expect(parseCalendarName("x".repeat(61)).ok).toBe(false);
});

test("a backup leaves calendars out, since their links are secrets", async () => {
  const space = await openTestNotebook();
  const link = orThrow(parseCalendarLink("https://calendar.example.com/private/abc/basic.ics"), "");
  await space.insert("calendars", { name: "Work", link });
  const { backup } = await exportNotebook(space);
  expect(JSON.stringify(backup)).not.toContain(link);
  await space.close();
});

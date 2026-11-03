import { expect, test } from "vite-plus/test";
import { isCalendar } from "../src/calendar";
import { HEAD_CHARS, readCapped } from "../src/read-capped";

const FEED = "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Test//EN\r\n";

/** A streamed response of these chunks, recording whether the reader cancelled it before the end. */
function streamed(chunks: string[]): { response: Response; cancelled: () => boolean } {
  let cancelled = false;
  const encoder = new TextEncoder();
  let index = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      const chunk = chunks[index++];
      if (chunk === undefined) controller.close();
      else controller.enqueue(encoder.encode(chunk));
    },
    cancel() {
      cancelled = true;
    },
  });
  return { response: new Response(body), cancelled: () => cancelled };
}

const calendarCap = {
  maxBytes: 1000,
  noun: "calendar",
  accepts: { test: isCalendar, error: "That link isn't a calendar" },
};

test("a calendar shorter than the head is checked whole once it ends", async () => {
  const { response } = streamed(["BEGIN:VCAL", "ENDAR\r\nEND:VCALENDAR\r\n"]);
  expect(await readCapped(response, calendarCap)).toEqual({
    ok: true,
    value: "BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n",
  });
});

test("a calendar whose head arrives across chunks is read on to the end", async () => {
  const text = FEED + "X".repeat(HEAD_CHARS) + "\r\nEND:VCALENDAR\r\n";
  const { response } = streamed([text.slice(0, 5), text.slice(5, 40), text.slice(40)]);
  expect(await readCapped(response, calendarCap)).toEqual({ ok: true, value: text });
});

test("anything else stops at the head, without reading the rest", async () => {
  const { response, cancelled } = streamed([
    "<!doctype html>".padEnd(HEAD_CHARS, " "),
    "never read",
    "never read either",
  ]);
  expect(await readCapped(response, calendarCap)).toEqual({
    ok: false,
    error: "That link isn't a calendar",
  });
  expect(cancelled()).toBe(true);
});

test("a body with nothing in it isn't a calendar, streamed or not", async () => {
  expect((await readCapped(streamed([]).response, calendarCap)).ok).toBe(false);
  // A 204 is ok and has a null body
  const noContent = new Response(null, { status: 204 });
  expect((await readCapped(noContent, calendarCap)).ok).toBe(false);
});

test("a body over the cap is refused", async () => {
  const { response, cancelled } = streamed([FEED, "X".repeat(1000)]);
  expect(await readCapped(response, calendarCap)).toEqual({
    ok: false,
    error: "That calendar is too large",
  });
  expect(cancelled()).toBe(true);
});

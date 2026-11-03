import { Err, Ok } from "@studio/utils";
import type { Result } from "@studio/utils";
import { occurrencesBetween, parseCalendar } from "./calendar-feed";
import type { Occurrence } from "./calendar-day";

/** A feed's text, and the range to expand its recurring events over. */
export type ReadRequest = { readonly text: string; readonly fromMs: number; readonly toMs: number };

/** The occurrences in the range, or why the feed couldn't be read. */
export type ReadReply = Result<Occurrence[], string>;

/**
 * Reads a calendar off the main thread. Expanding a recurring event steps
 * through every occurrence since it began, about half a second for a few dozen
 * weekly events going back years, which would hold up typing.
 */
self.onmessage = (event: MessageEvent<ReadRequest>) => {
  const { text, fromMs, toMs } = event.data;
  const calendar = parseCalendar(text);
  const reply: ReadReply = calendar.ok
    ? Ok(occurrencesBetween(calendar.value, fromMs, toMs))
    : Err("That link didn't return a calendar the notebook can read.");
  self.postMessage(reply);
};

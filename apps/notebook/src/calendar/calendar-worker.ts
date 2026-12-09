import { occurrencesBetween, parseCalendar } from "./calendar-feed";
import type { ReadContext } from "./calendar-feed";
import type { CalendarOccurrence } from "./calendar-event";

/** Each calendar's iCalendar texts, and the range to expand recurring events over. */
export type ExpandRequest = {
  readonly calendars: readonly (ReadContext & { readonly texts: readonly string[] })[];
  readonly fromMs: number;
  readonly toMs: number;
};

/**
 * Expands calendars off the main thread. Expanding a recurring event steps
 * through every occurrence since it began, about half a second for a few dozen
 * weekly events going back years, which would hold up typing.
 */
self.onmessage = (event: MessageEvent<ExpandRequest>) => {
  const { calendars, fromMs, toMs } = event.data;
  const occurrences: CalendarOccurrence[] = calendars.flatMap(({ texts, ...context }) =>
    occurrencesBetween(parseCalendar(texts, context), fromMs, toMs),
  );
  self.postMessage(occurrences);
};

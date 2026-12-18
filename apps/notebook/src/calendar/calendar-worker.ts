import { occurrencesBetween, parseCalendar } from "./calendar-feed";
import type { ReadContext } from "./calendar-feed";
import type { CalendarOccurrence } from "./calendar-event";

export type ExpandRequest = {
  readonly calendars: readonly (ReadContext & { readonly texts: readonly string[] })[];
  readonly fromMs: number;
  readonly toMs: number;
};

self.onmessage = (event: MessageEvent<ExpandRequest>) => {
  const { calendars, fromMs, toMs } = event.data;
  const occurrences: CalendarOccurrence[] = calendars.flatMap(({ texts, ...context }) =>
    occurrencesBetween(parseCalendar(texts, context), fromMs, toMs),
  );
  self.postMessage(occurrences);
};

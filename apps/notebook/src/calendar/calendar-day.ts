import { absurd, addDays, startOfDay } from "@studio/utils";

/** One occurrence of an event, at the instants it starts and ends. An all-day one runs between local midnights. */
export type Occurrence = {
  readonly title: string;
  readonly allDay: boolean;
  readonly startMs: number;
  readonly endMs: number;
};

/**
 * An event as it falls on one day. One that began on an earlier day is
 * `ending`; one that covers the whole day, timed or not, is `all-day`.
 */
export type CalendarEvent =
  | { readonly kind: "all-day"; readonly title: string }
  | { readonly kind: "ending"; readonly title: string; readonly endMs: number }
  | {
      readonly kind: "timed";
      readonly title: string;
      readonly startMs: number;
      readonly endMs: number;
    };

/**
 * Whether an occurrence falls in `[fromMs, toMs)`. One with no length, such as
 * a reminder, counts where it starts.
 */
function overlaps(occurrence: Occurrence, fromMs: number, toMs: number): boolean {
  const { startMs, endMs } = occurrence;
  return startMs < toMs && (endMs > fromMs || startMs >= fromMs);
}

/** An event as it falls on a day, with the occurrence it came from. */
export type DayEvent<O extends Occurrence> = {
  readonly event: CalendarEvent;
  readonly occurrence: O;
};

/**
 * The events on `day` in local time, from occurrences that cover it: all-day
 * ones first, then those ending, then the rest by start.
 */
export function eventsOnDay<O extends Occurrence>(
  occurrences: readonly O[],
  day: Date,
): DayEvent<O>[] {
  const dayStart = startOfDay(day);
  const dayStartMs = dayStart.getTime();
  const dayEndMs = addDays(dayStart, 1).getTime();
  return occurrences
    .filter((occurrence) => overlaps(occurrence, dayStartMs, dayEndMs))
    .map((occurrence) => ({ event: placeOnDay(occurrence, dayStartMs, dayEndMs), occurrence }))
    .sort((a, b) => compareEvents(a.event, b.event));
}

function placeOnDay(occurrence: Occurrence, dayStartMs: number, dayEndMs: number): CalendarEvent {
  const { title, allDay, startMs, endMs } = occurrence;
  if (allDay || (startMs < dayStartMs && endMs >= dayEndMs)) return { kind: "all-day", title };
  if (startMs < dayStartMs) return { kind: "ending", title, endMs };
  return { kind: "timed", title, startMs, endMs };
}

const KIND_ORDER = { "all-day": 0, ending: 1, timed: 2 } as const;

/** The order a day lists events in. */
function compareEvents(a: CalendarEvent, b: CalendarEvent): number {
  return (
    KIND_ORDER[a.kind] - KIND_ORDER[b.kind] ||
    sortMs(a) - sortMs(b) ||
    a.title.localeCompare(b.title)
  );
}

function sortMs(event: CalendarEvent): number {
  switch (event.kind) {
    case "all-day":
      return 0;
    case "ending":
      return event.endMs;
    case "timed":
      return event.startMs;
    default:
      return absurd(event);
  }
}

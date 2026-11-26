import { platform } from "#platform";
import { useStore } from "@nanostores/react";
import { addDays, startOfDay } from "@studio/utils";
import { atom } from "nanostores";
import { useEffect, useMemo } from "react";
import {
  calendarAccess,
  calendarEvents,
  deviceCalendars,
  requestCalendarAccess,
  watchCalendars,
} from "./calendar-native";
import type { CalendarAccess, CalendarOccurrence, DeviceCalendar } from "./calendar-native";

/**
 * What this device has read of its calendars. Nothing is stored or synced:
 * EventKit already holds them, and each device has its own.
 */
export type CalendarState =
  /** Where there are no device calendars to read, as on the web. */
  | { readonly kind: "unavailable" }
  | { readonly kind: "loading" }
  | { readonly kind: "no-access"; readonly access: Exclude<CalendarAccess, "granted"> }
  | {
      readonly kind: "ready";
      readonly calendars: readonly DeviceCalendar[];
      readonly occurrences: readonly CalendarOccurrence[];
    }
  | { readonly kind: "failed"; readonly error: string };

const $calendarState = atom<CalendarState>(
  platform.calendar === null ? { kind: "unavailable" } : { kind: "loading" },
);

/** Calendars switched off in Settings, kept on this device: EventKit's IDs differ on each. */
const HIDDEN_KEY = "notebook.hidden-calendars";
const $hiddenCalendarIds = atom<ReadonlySet<string>>(readHiddenCalendarIds());

export function useCalendarState(): CalendarState {
  return useStore($calendarState);
}

export function useHiddenCalendarIds(): ReadonlySet<string> {
  return useStore($hiddenCalendarIds);
}

/** The calendars switched on, and their occurrences, or null until they're readable. */
export function useVisibleCalendars(): {
  readonly calendars: readonly DeviceCalendar[];
  readonly occurrences: readonly CalendarOccurrence[];
} | null {
  const state = useCalendarState();
  const hidden = useHiddenCalendarIds();
  // Kept the same between renders, so the day's events are only placed again when something changed
  return useMemo(() => {
    if (state.kind !== "ready") return null;
    return {
      calendars: state.calendars.filter(({ id }) => !hidden.has(id)),
      occurrences: state.occurrences.filter(({ calendarId }) => !hidden.has(calendarId)),
    };
  }, [state, hidden]);
}

export function setCalendarShown(calendarId: string, shown: boolean): void {
  const next = new Set($hiddenCalendarIds.get());
  if (shown) next.delete(calendarId);
  else next.add(calendarId);
  $hiddenCalendarIds.set(next);
  localStorage.setItem(HIDDEN_KEY, JSON.stringify([...next]));
}

/** Asks for access, the first time, then reads the calendars if it was given. */
export async function connectCalendars(): Promise<void> {
  const access = await requestCalendarAccess();
  if (!access.ok) {
    $calendarState.set({ kind: "failed", error: access.error });
    return;
  }
  await readCalendars();
}

/**
 * Keeps the calendars current: read whole on opening, after `readLaunchCalendars`
 * read the weeks on screen, again whenever EventKit says they changed, and on
 * coming back to the app, which is when access changed in System Settings would
 * show. Mounted once, in the root layout.
 */
export function useCalendarSync(): void {
  useEffect(() => {
    void readCalendars();
    const stopWatching = watchCalendars(() => void readCalendars());
    const readIfVisible = () => {
      if (document.visibilityState === "visible") void readCalendars();
    };
    document.addEventListener("visibilitychange", readIfVisible);
    return () => {
      stopWatching();
      document.removeEventListener("visibilitychange", readIfVisible);
    };
  }, []);
}

/** The events read, as epoch milliseconds: the start is included, the end is not. */
type Span = { readonly startMs: number; readonly endMs: number };

/** From the start of last year to the end of next, within EventKit's four years. */
function fullSpan(): Span {
  const year = new Date().getFullYear();
  return {
    startMs: new Date(year - 1, 0, 1).getTime(),
    endMs: new Date(year + 2, 0, 1).getTime(),
  };
}

/** Long enough for EventKit's usual reply, short enough not to be felt as a slow launch. Unmeasured. */
const LAUNCH_WAIT_MS = 300;

/**
 * Reads the calendars before the first render, so the days on screen open with
 * their events rather than shifting down when they arrive. Only the weeks
 * around today: three years of events take EventKit long enough to hold up
 * opening the app. `useCalendarSync` reads the rest once the page is up.
 * Resolves after `LAUNCH_WAIT_MS` at most: a slow or stuck EventKit must not
 * hold the app blank, so the page opens and its events arrive when they do.
 */
export function readLaunchCalendars(): Promise<void> {
  const today = startOfDay(new Date());
  const read = readCalendars({
    startMs: addDays(today, -7).getTime(),
    endMs: addDays(today, 15).getTime(),
  });
  const waited = new Promise<void>((resolve) => setTimeout(resolve, LAUNCH_WAIT_MS));
  return Promise.race([read, waited]);
}

/**
 * One read at a time, as EventKit says a sync changed things many times over.
 * A call while one runs queues its span to read after, so the last change is
 * always read, and only the newest read's state is kept.
 */
let reading: Promise<void> | null = null;
let queued: Span | null = null;

function readCalendars(span: Span = fullSpan()): Promise<void> {
  if (platform.calendar === null) return Promise.resolve();
  queued = span;
  if (reading !== null) return reading;
  reading = (async () => {
    try {
      while (queued !== null) {
        const next = queued;
        queued = null;
        const state = await readState(next);
        if (queued === null) $calendarState.set(state);
      }
    } finally {
      reading = null;
    }
  })();
  return reading;
}

async function readState({ startMs, endMs }: Span): Promise<CalendarState> {
  const access = await calendarAccess();
  if (!access.ok) return { kind: "failed", error: access.error };
  if (access.value !== "granted") return { kind: "no-access", access: access.value };

  const [calendars, occurrences] = await Promise.all([
    deviceCalendars(),
    calendarEvents(startMs, endMs),
  ]);
  if (!calendars.ok) return { kind: "failed", error: calendars.error };
  if (!occurrences.ok) return { kind: "failed", error: occurrences.error };
  return { kind: "ready", calendars: calendars.value, occurrences: occurrences.value };
}

function readHiddenCalendarIds(): ReadonlySet<string> {
  const stored = localStorage.getItem(HIDDEN_KEY);
  if (stored === null) return new Set();
  try {
    const ids: unknown = JSON.parse(stored);
    if (Array.isArray(ids)) return new Set(ids.filter((id) => typeof id === "string"));
  } catch {
    // Unreadable, so every calendar shows, as on a new device.
  }
  return new Set();
}

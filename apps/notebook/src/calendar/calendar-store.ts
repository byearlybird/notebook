import { useStore } from "@nanostores/react";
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
  | { readonly kind: "loading" }
  | { readonly kind: "no-access"; readonly access: Exclude<CalendarAccess, "granted"> }
  | {
      readonly kind: "ready";
      readonly calendars: readonly DeviceCalendar[];
      readonly occurrences: readonly CalendarOccurrence[];
    }
  | { readonly kind: "failed"; readonly error: string };

const $calendarState = atom<CalendarState>({ kind: "loading" });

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
 * Keeps the calendars current: read on opening, again whenever EventKit says
 * they changed, and on coming back to the app, which is when access changed
 * in System Settings would show. Mounted once, in the root layout.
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

/**
 * One read at a time, as EventKit says a sync changed things many times over.
 * A call while one runs marks it to run once more after, so the last change
 * is always read, and only the newest read's state is kept.
 */
let reading: Promise<void> | null = null;
let readAgain = false;

function readCalendars(): Promise<void> {
  if (reading !== null) {
    readAgain = true;
    return reading;
  }
  reading = (async () => {
    try {
      do {
        readAgain = false;
        const state = await readState();
        if (!readAgain) $calendarState.set(state);
      } while (readAgain);
    } finally {
      reading = null;
    }
  })();
  return reading;
}

/** Events from the start of last year to the end of next, within EventKit's four years. */
async function readState(): Promise<CalendarState> {
  const access = await calendarAccess();
  if (!access.ok) return { kind: "failed", error: access.error };
  if (access.value !== "granted") return { kind: "no-access", access: access.value };

  const year = new Date().getFullYear();
  const [calendars, occurrences] = await Promise.all([
    deviceCalendars(),
    calendarEvents(new Date(year - 1, 0, 1).getTime(), new Date(year + 2, 0, 1).getTime()),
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

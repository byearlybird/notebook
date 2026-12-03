import { platform } from "#platform";
import { addDays, Err, isRecord, Ok, startOfDay } from "@studio/utils";
import type { Result } from "@studio/utils";
import type { Occurrence } from "./calendar-day";

/**
 * The device's calendars, through `plugins/tauri-plugin-calendar`, which
 * reads EventKit. Each reply is checked here once, so the rest of the app
 * holds plain types; a failed command is a sentence to show. The web has no
 * plugin, and the store reads nothing there (`calendar-store.ts`).
 */

export type CalendarAccess = "granted" | "denied" | "not-determined" | "restricted";

/** A calendar on this device. Its ID is EventKit's, which differs on each device. */
export type DeviceCalendar = {
  readonly id: string;
  readonly title: string;
  /** The account it belongs to, such as "iCloud" or a Google address. */
  readonly source: string;
};

/** `id` is EventKit's for the event, shared by a repeating event's occurrences; null if it has none. */
export type CalendarOccurrence = Occurrence & {
  readonly id: string | null;
  readonly calendarId: string;
};

export type AttendeeStatus = "accepted" | "declined" | "tentative" | "pending" | "unknown";

export type Attendee = {
  /** Their name, or their address when EventKit has no name. */
  readonly name: string;
  readonly status: AttendeeStatus;
  readonly isCurrentUser: boolean;
};

/** What a row doesn't show of an event, read when it's opened. */
export type EventDetails = {
  /** Where it is, unless that's only its link. */
  readonly location: string | null;
  /** Its URL, or else the first web address in its location or notes, such as a video call's. */
  readonly link: string | null;
  readonly attendees: readonly Attendee[];
};

const FAILED = "Couldn't read your calendars.";

export function calendarAccess(): Promise<Result<CalendarAccess, string>> {
  return run("plugin:calendar|access", {}, parseAccess);
}

/** Asks the user, the first time; after that it says what they chose. */
export function requestCalendarAccess(): Promise<Result<CalendarAccess, string>> {
  return run("plugin:calendar|request_access", {}, parseAccess);
}

export function deviceCalendars(): Promise<Result<DeviceCalendar[], string>> {
  return run("plugin:calendar|calendars", {}, (reply) => parseList(reply, parseCalendar));
}

/** Occurrences in `[fromMs, toMs)`, repeats expanded and cancelled ones left out. At most four years. */
export function calendarEvents(
  fromMs: number,
  toMs: number,
): Promise<Result<CalendarOccurrence[], string>> {
  return run("plugin:calendar|events", { fromMs, toMs }, (reply) =>
    parseList(reply, parseOccurrence),
  );
}

/**
 * The details of the occurrence of event `id` starting at `startMs`, which an
 * edited occurrence of a repeating event has of its own.
 */
export function eventDetails(id: string, startMs: number): Promise<Result<EventDetails, string>> {
  return run("plugin:calendar|event_details", { id, startMs }, parseDetails);
}

/**
 * Calls `onChange` whenever the device's calendars or events change, or
 * access is granted. Nothing can unregister the channel, so once stopped its
 * later messages are ignored.
 */
export function watchCalendars(onChange: () => void): () => void {
  let watching = true;
  platform.calendar
    ?.watch(() => {
      if (watching) onChange();
    })
    .catch((error: unknown) => {
      console.error("Couldn't watch the calendars", error);
    });
  return () => {
    watching = false;
  };
}

/**
 * EventKit ends an all-day event at 23:59:59 on its last day; an
 * `Occurrence` ends it at the next local midnight.
 */
export function allDayEndMs(endMs: number): number {
  const midnight = startOfDay(new Date(endMs));
  return midnight.getTime() === endMs ? endMs : addDays(midnight, 1).getTime();
}

async function run<T>(
  command: string,
  args: Record<string, unknown>,
  parse: (reply: unknown) => T | null,
): Promise<Result<T, string>> {
  if (platform.calendar === null) return Err(FAILED);
  let reply: unknown;
  try {
    reply = await platform.calendar.invoke(command, args);
  } catch (error) {
    console.error(`The calendar plugin's ${command} failed`, error);
    return Err(FAILED);
  }
  const parsed = parse(reply);
  if (parsed === null) {
    console.error(`The calendar plugin's ${command} replied with something else`, reply);
    return Err(FAILED);
  }
  return Ok(parsed);
}

function parseAccess(reply: unknown): CalendarAccess | null {
  if (!isRecord(reply)) return null;
  switch (reply.kind) {
    case "granted":
    case "denied":
    case "not-determined":
    case "restricted":
      return reply.kind;
    default:
      return null;
  }
}

function parseCalendar(item: unknown): DeviceCalendar | null {
  if (!isRecord(item)) return null;
  const { id, title, source } = item;
  if (typeof id !== "string" || typeof title !== "string" || typeof source !== "string") {
    return null;
  }
  return { id, title, source };
}

function parseOccurrence(item: unknown): CalendarOccurrence | null {
  if (!isRecord(item)) return null;
  const { id, calendarId, title, allDay, startMs, endMs } = item;
  if (
    typeof id !== "string" ||
    typeof calendarId !== "string" ||
    typeof title !== "string" ||
    typeof allDay !== "boolean" ||
    typeof startMs !== "number" ||
    typeof endMs !== "number"
  ) {
    return null;
  }
  return {
    id: id === "" ? null : id,
    calendarId,
    title: title.trim() || "Untitled event",
    allDay,
    startMs,
    endMs: allDay ? allDayEndMs(endMs) : endMs,
  };
}

function parseDetails(reply: unknown): EventDetails | null {
  if (!isRecord(reply)) return null;
  const location = optionalText(reply.location);
  const url = optionalText(reply.url);
  const notes = optionalText(reply.notes);
  const attendees = parseList(reply.attendees, parseAttendee);
  if (location === undefined || url === undefined || notes === undefined || attendees === null) {
    return null;
  }
  const link = eventLink(url, location, notes);
  return {
    location: location === null || location === link ? null : location,
    link,
    attendees,
  };
}

function parseAttendee(item: unknown): Attendee | null {
  if (!isRecord(item)) return null;
  const { name, email, status, isCurrentUser } = item;
  if (typeof name !== "string" || typeof email !== "string" || typeof isCurrentUser !== "boolean") {
    return null;
  }
  const parsedStatus = parseAttendeeStatus(status);
  if (parsedStatus === null) return null;
  return { name: name.trim() || email, status: parsedStatus, isCurrentUser };
}

function parseAttendeeStatus(status: unknown): AttendeeStatus | null {
  switch (status) {
    case "accepted":
    case "declined":
    case "tentative":
    case "pending":
    case "unknown":
      return status;
    default:
      return null;
  }
}

/** Text that may be missing: trimmed, null when absent or blank, undefined when it isn't text. */
function optionalText(value: unknown): string | null | undefined {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") return undefined;
  return value.trim() || null;
}

const WEB_ADDRESS = /https?:\/\/[^\s<>"]+/g;

/**
 * Hosts of video-call services. Invitations also carry links to agendas, docs
 * and tools (Linear, Lattice, ...), which aren't what the link should open.
 */
const MEETING_HOSTS = [
  "zoom.us",
  "zoomgov.com",
  "meet.google.com",
  "teams.microsoft.com",
  "teams.live.com",
  "webex.com",
  "whereby.com",
  "meet.jit.si",
  "chime.aws",
  "gotomeeting.com",
  "meet.goto.com",
  "facetime.apple.com",
];

function isMeetingLink(address: string): boolean {
  let host: string;
  try {
    host = new URL(address).hostname;
  } catch {
    return false;
  }
  return MEETING_HOSTS.some(
    (meetingHost) => host === meetingHost || host.endsWith(`.${meetingHost}`),
  );
}

/**
 * The event's video-call link: its URL when that's one, or else the first one
 * in its location or notes, where invitations put them. A trailing full stop,
 * comma or closing bracket is the sentence's, not the address's.
 */
export function eventLink(
  url: string | null,
  location: string | null,
  notes: string | null,
): string | null {
  if (url !== null && isMeetingLink(url)) return url;
  for (const text of [location, notes]) {
    for (const match of text?.matchAll(WEB_ADDRESS) ?? []) {
      const address = match[0].replace(/[.,;:)\]]+$/, "");
      if (isMeetingLink(address)) return address;
    }
  }
  return null;
}

function parseList<T>(reply: unknown, parseItem: (item: unknown) => T | null): T[] | null {
  if (!Array.isArray(reply)) return null;
  const items: T[] = [];
  for (const item of reply) {
    const parsed = parseItem(item);
    if (parsed === null) return null;
    items.push(parsed);
  }
  return items;
}

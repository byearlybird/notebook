import type { Occurrence } from "./calendar-day";

export type Calendar = {
  readonly id: string;
  readonly title: string;
};

/** An occurrence with all a drawer shows of it, so opening one reads nothing more. */
export type CalendarOccurrence = Occurrence & {
  readonly calendarId: string;
  readonly details: EventDetails;
};

export type AttendeeStatus = "accepted" | "declined" | "tentative" | "pending" | "unknown";

export type Attendee = {
  /** Their name, or their address when the event has no name for them. */
  readonly name: string;
  readonly status: AttendeeStatus;
  readonly isCurrentUser: boolean;
};

/** What a row doesn't show of an event. */
export type EventDetails = {
  /** Where it is, unless that's only its link. */
  readonly location: string | null;
  /** Its URL, or else the first web address in its location or notes, such as a video call's. */
  readonly link: string | null;
  readonly attendees: readonly Attendee[];
};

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

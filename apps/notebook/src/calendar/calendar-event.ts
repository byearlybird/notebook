import type { Occurrence } from "./calendar-day";

export type Calendar = {
  readonly id: string;
  readonly title: string;
};

export type CalendarOccurrence = Occurrence & {
  readonly calendarId: string;
  readonly details: EventDetails;
};

export type AttendeeStatus = "accepted" | "declined" | "tentative" | "pending" | "unknown";

export type Attendee = {
  readonly name: string;
  readonly status: AttendeeStatus;
  readonly isCurrentUser: boolean;
};

export type EventDetails = {
  readonly location: string | null;
  readonly link: string | null;
  readonly attendees: readonly Attendee[];
};

const WEB_ADDRESS = /https?:\/\/[^\s<>"]+/g;

/**
 * Invitations also carry links to agendas, docs and tools, which aren't what the link should open.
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

/** A trailing full stop, comma or closing bracket is the sentence's, not the address's. */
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

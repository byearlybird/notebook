import {
  ArrowSquareOutIcon,
  CalendarBlankIcon,
  CheckCircleIcon,
  CircleIcon,
  ClockIcon,
  MapPinIcon,
  QuestionIcon,
  UsersIcon,
  XCircleIcon,
} from "@phosphor-icons/react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { absurd, addDays, formatDateRange, isSameDay } from "@studio/utils";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { eventDetails } from "./calendar-native";
import type { Attendee, AttendeeStatus, CalendarOccurrence, EventDetails } from "./calendar-native";

type DetailsState =
  | { readonly kind: "loading" }
  | { readonly kind: "ready"; readonly details: EventDetails }
  | { readonly kind: "failed" };

/**
 * An event's run time, calendar, place, link and attendees, for a drawer.
 * The last three are read from EventKit when it opens, not with the day's events.
 */
export function EventFacts({
  occurrence,
  calendarName,
}: {
  occurrence: CalendarOccurrence;
  calendarName: string | null;
}) {
  const details = useEventDetails(occurrence);
  return (
    <dl className="flex flex-col gap-3 text-label">
      <Fact icon={<ClockIcon />} label="Time">
        {runTime(occurrence)}
        <span className="text-text-muted"> · {duration(occurrence)}</span>
      </Fact>
      {calendarName !== null && (
        <Fact icon={<CalendarBlankIcon />} label="Calendar">
          {calendarName}
        </Fact>
      )}
      <DetailFacts state={details} />
    </dl>
  );
}

function DetailFacts({ state }: { state: DetailsState }) {
  switch (state.kind) {
    case "loading":
      return null;
    case "failed":
      return <p className="text-caption text-danger">Couldn't read this event's details.</p>;
    case "ready":
      return <ReadyFacts details={state.details} />;
    default:
      return absurd(state);
  }
}

function ReadyFacts({ details }: { details: EventDetails }) {
  const { location, link, attendees } = details;
  return (
    <>
      {location !== null && (
        <Fact icon={<MapPinIcon />} label="Location">
          <span className="wrap-anywhere">{location}</span>
        </Fact>
      )}
      {link !== null && (
        <Fact icon={<ArrowSquareOutIcon />} label="Link">
          <button
            type="button"
            className="text-left text-info underline-offset-2 wrap-anywhere hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
            onClick={() => void openLink(link)}
          >
            {linkLabel(link)}
          </button>
        </Fact>
      )}
      {attendees.length > 0 && (
        <Fact icon={<UsersIcon />} label="Attendees">
          <ul className="flex flex-col gap-1.5">
            {attendees.map((attendee, index) => (
              // Attendees have no ID, and the list is read-only
              <AttendeeRow key={index} attendee={attendee} />
            ))}
          </ul>
        </Fact>
      )}
    </>
  );
}

function Fact({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  return (
    <div className="flex gap-3">
      <dt className="pt-0.5 text-text-muted [&>svg]:size-4">
        {icon}
        <span className="sr-only">{label}</span>
      </dt>
      <dd className="min-w-0 flex-1">{children}</dd>
    </div>
  );
}

function AttendeeRow({ attendee }: { attendee: Attendee }) {
  return (
    <li className="flex items-center gap-2">
      <span className={`shrink-0 [&>svg]:size-3.5 ${STATUS_COLOR[attendee.status]}`}>
        <StatusIcon status={attendee.status} />
        <span className="sr-only">{STATUS_LABEL[attendee.status]}</span>
      </span>
      <span className="min-w-0 truncate">
        {attendee.name}
        {attendee.isCurrentUser && <span className="text-text-muted"> (you)</span>}
      </span>
    </li>
  );
}

const STATUS_LABEL: Record<AttendeeStatus, string> = {
  accepted: "Going",
  declined: "Not going",
  tentative: "Maybe",
  pending: "Hasn't answered",
  unknown: "Unknown",
};

const STATUS_COLOR: Record<AttendeeStatus, string> = {
  accepted: "text-success",
  declined: "text-danger",
  tentative: "text-text-muted",
  pending: "text-text-disabled",
  unknown: "text-text-disabled",
};

function StatusIcon({ status }: { status: AttendeeStatus }) {
  switch (status) {
    case "accepted":
      return <CheckCircleIcon weight="fill" aria-hidden="true" />;
    case "declined":
      return <XCircleIcon weight="fill" aria-hidden="true" />;
    case "tentative":
      return <QuestionIcon aria-hidden="true" />;
    case "pending":
    case "unknown":
      return <CircleIcon aria-hidden="true" />;
    default:
      return absurd(status);
  }
}

const NO_DETAILS: EventDetails = { location: null, link: null, attendees: [] };

/** Reads the occurrence's details from EventKit once its drawer shows it. */
function useEventDetails({ id, startMs }: CalendarOccurrence): DetailsState {
  // Tagged with the occurrence it was read for, so another's read shows as loading.
  const [read, setRead] = useState<{ id: string; startMs: number; state: DetailsState } | null>(
    null,
  );
  useEffect(() => {
    if (id === null) return;
    let current = true;
    void eventDetails(id, startMs).then((result) => {
      if (!current) return;
      const state: DetailsState = result.ok
        ? { kind: "ready", details: result.value }
        : { kind: "failed" };
      setRead({ id, startMs, state });
    });
    return () => {
      current = false;
    };
  }, [id, startMs]);

  // An event EventKit gave no identifier has nothing more to read.
  if (id === null) return { kind: "ready", details: NO_DETAILS };
  return read?.id === id && read.startMs === startMs ? read.state : { kind: "loading" };
}

async function openLink(link: string): Promise<void> {
  try {
    await openUrl(link);
  } catch (error) {
    console.error("Couldn't open the event's link", error);
  }
}

/** The link's host, which says more at a glance than its whole address, such as `zoom.us`. */
function linkLabel(link: string): string {
  try {
    return new URL(link).host || link;
  } catch {
    return link;
  }
}

const TIME: Intl.DateTimeFormatOptions = { hour: "numeric", minute: "2-digit" };
const DAY_AND_TIME: Intl.DateTimeFormatOptions = { month: "short", day: "numeric", ...TIME };

/**
 * When it runs: `All day` or the days an all-day event covers, the times of
 * one within a day, and the days and times of one that crosses midnight.
 */
function runTime({ allDay, startMs, endMs }: CalendarOccurrence): string {
  const start = new Date(startMs);
  if (allDay) {
    const lastDay = addDays(new Date(endMs), -1);
    return lastDay.getTime() <= startMs ? "All day" : formatDateRange(start, lastDay);
  }
  const end = new Date(endMs);
  const sameDay = isSameDay(start, end);
  return new Intl.DateTimeFormat(undefined, sameDay ? TIME : DAY_AND_TIME).formatRange(start, end);
}

/** How long it runs: `45 min`, `1 hr 30 min`, or whole days for an all-day event. */
function duration({ allDay, startMs, endMs }: CalendarOccurrence): string {
  if (allDay) {
    // Counted in calendar days, so a daylight saving change doesn't make one 23 hours.
    const days = Math.round((endMs - startMs) / (24 * 60 * 60 * 1000));
    return days === 1 ? "1 day" : `${days} days`;
  }
  const minutes = Math.round((endMs - startMs) / (60 * 1000));
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest} min`;
  return rest === 0 ? `${hours} hr` : `${hours} hr ${rest} min`;
}

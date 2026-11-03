import { s } from "@byearlybird/starling-client";
import type { Infer } from "@byearlybird/starling-client";
import { Err, Ok } from "@studio/utils";
import type { Branded, ParseError, Result } from "@studio/utils";
import { compareStrings } from "../entries/entry-model";

/** A calendar's ID, made by the device that added the calendar. */
export type CalendarID = Branded<string, "CalendarID">;

const newCalendarID = (): CalendarID => crypto.randomUUID() as CalendarID;

/** A calendar's private iCal link, as https. Made only by `parseCalendarLink`. */
export type CalendarLink = Branded<string, "CalendarLink">;

const MAX_LINK_CHARS = 2048;
const MAX_NAME_CHARS = 60;

/**
 * A calendar whose events show beside the days, such as "Personal" or
 * "Work". It syncs, encrypted like everything else, so each calendar is
 * added once per account rather than once per device. The link is a secret
 * that reads the calendar, so backups leave it out.
 */
export const calendarSchema = s.object({
  id: s.default(s.string<CalendarID>(), newCalendarID),
  /** What the calendar is called in Settings and beside its events. */
  name: s.string(),
  link: s.string<CalendarLink>(),
  /** Orders calendars in Settings. */
  createdAt: s.default(s.string(), () => new Date().toISOString()),
});
export type Calendar = Infer<typeof calendarSchema>;

/**
 * A pasted iCal link, made https. A `webcal:` link names the same file for
 * calendar apps to subscribe to; iCloud's public calendars give one. Plain
 * http is refused: the link is a secret, and so is what it returns.
 */
export function parseCalendarLink(input: string): Result<CalendarLink, ParseError> {
  const text = input.trim().replace(/^webcal:\/\//i, "https://");
  const url = text.length <= MAX_LINK_CHARS ? URL.parse(text) : null;
  if (url === null || url.protocol !== "https:") {
    return Err({ kind: "invalid", label: "calendar link" });
  }
  return Ok(url.href as CalendarLink);
}

/** A calendar's name as typed, trimmed. */
export function parseCalendarName(input: string): Result<string, ParseError> {
  const name = input.trim();
  if (name.length === 0) return Err({ kind: "invalid", label: "calendar name" });
  if (name.length > MAX_NAME_CHARS) {
    return Err({
      kind: "too-large",
      label: "calendar name",
      max: MAX_NAME_CHARS,
      unit: "characters",
    });
  }
  return Ok(name);
}

/** Oldest first, so a new calendar joins the end of the list. */
export function compareCalendars(left: Calendar, right: Calendar): number {
  if (left.createdAt !== right.createdAt) return left.createdAt < right.createdAt ? -1 : 1;
  return compareStrings(left.id, right.id);
}

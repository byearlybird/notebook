import type { Branded } from "@studio/utils";
import type { CalendarProvider } from "./caldav";

/** A linked calendar account's ID, made by the device that linked it. */
export type CalendarAccountID = Branded<string, "CalendarAccountID">;

export const newCalendarAccountID = (): CalendarAccountID =>
  crypto.randomUUID() as CalendarAccountID;

/** One of the account's calendars. Its URL is its ID: the same on every device. */
export type AccountCalendar = {
  url: string;
  title: string;
  /** Switched on in Settings. Kept on the record, so a switch syncs. */
  shown: boolean;
};

/**
 * An iCloud or Fastmail account the notebook reads calendars from, over CalDAV
 * (docs/decisions/calendars.md). Synced, so it's linked once for every device,
 * and sealed with the account's key like every record, so earlybird-sync stores
 * the app password unread. It's never in a backup file, which isn't sealed.
 */
export type CalendarAccount = {
  id: CalendarAccountID;
  provider: CalendarProvider;
  /** The email address or Apple Account the app password was made for. */
  username: string;
  appPassword: string;
  /** The user's own addresses, as the server lists them, to tell which attendee is them. */
  addresses: string[];
  /** As discovery last found them. */
  calendars: AccountCalendar[];
};

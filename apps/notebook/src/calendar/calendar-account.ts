import type { Branded } from "@studio/utils";
import type { CalendarProvider } from "./caldav";

export type CalendarAccountID = Branded<string, "CalendarAccountID">;

export const newCalendarAccountID = (): CalendarAccountID =>
  crypto.randomUUID() as CalendarAccountID;

export type AccountCalendar = {
  url: string;
  title: string;
  shown: boolean;
};

/**
 * Never in a backup file, which isn't sealed as records are: it holds the app password.
 */
export type CalendarAccount = {
  id: CalendarAccountID;
  provider: CalendarProvider;
  username: string;
  appPassword: string;
  addresses: string[];
  calendars: AccountCalendar[];
};

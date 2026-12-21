import type { Stored } from "../collections";
import type { CalendarProvider } from "./caldav";

export type CalendarAccountID = string;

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

export type CalendarAccountCollections = Stored<{ calendarAccounts: CalendarAccount }>;

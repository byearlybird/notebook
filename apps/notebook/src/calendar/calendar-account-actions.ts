import type { NotebookDb } from "../db";
import { insert } from "../records";
import type { NotebookTx } from "../records";
import type { CalendarProvider, Discovery } from "./caldav";
import { newCalendarAccountID } from "./calendar-account";
import type { AccountCalendar, CalendarAccountID } from "./calendar-account";

export const calendarAccountMutators = {
  /** Links an account whose calendars were just discovered, every calendar shown. */
  addCalendarAccount: (
    tx: NotebookTx,
    account: { provider: CalendarProvider; username: string; appPassword: string },
    discovery: Discovery,
  ) => {
    insert(tx, "calendarAccounts", {
      id: newCalendarAccountID(),
      ...account,
      addresses: [...discovery.addresses],
      calendars: discovery.calendars.map(({ url, title }) => ({ url, title, shown: true })),
    });
  },

  removeCalendarAccount: (tx: NotebookTx, id: CalendarAccountID) => {
    tx.delete("calendarAccounts", id);
  },

  /**
   * Takes the account's calendars as discovery found them again, keeping each
   * one's switch; a calendar new since then shows.
   */
  updateAccountCalendars: (tx: NotebookTx, id: CalendarAccountID, discovery: Discovery) => {
    const stored = tx.get("calendarAccounts", id);
    // Removed on another device meanwhile, and not to be brought back.
    if (stored === undefined) return;
    const shown = new Map(stored.calendars.map(({ url, shown }) => [url, shown]));
    const calendars: AccountCalendar[] = discovery.calendars.map(({ url, title }) => ({
      url,
      title,
      shown: shown.get(url) ?? true,
    }));
    tx.update("calendarAccounts", id, { calendars, addresses: [...discovery.addresses] });
  },

  setCalendarShown: (tx: NotebookTx, id: CalendarAccountID, url: string, shown: boolean) => {
    const stored = tx.get("calendarAccounts", id);
    if (stored === undefined) return;
    const calendars = stored.calendars.map((calendar) =>
      calendar.url === url ? { ...calendar, shown } : calendar,
    );
    tx.update("calendarAccounts", id, { calendars });
  },
};

export type CalendarAccountActions = Pick<
  NotebookDb["mutate"],
  keyof typeof calendarAccountMutators
>;

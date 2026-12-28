import type { Actions } from "../actions";
import type { Tx } from "@byearlybird/starling-db";
import { recordsIn } from "../collections";
import type { CalendarProvider, Discovery } from "./caldav";
import type {
  AccountCalendar,
  CalendarAccountCollections,
  CalendarAccountID,
} from "./calendar-account";

type CalendarAccountTx = Tx<CalendarAccountCollections>;

const { insert } = recordsIn<CalendarAccountCollections>();

export const calendarAccountMutators = {
  addCalendarAccount: (
    tx: CalendarAccountTx,
    account: { provider: CalendarProvider; username: string; appPassword: string },
    discovery: Discovery,
  ) => {
    insert(tx, "calendarAccounts", {
      id: crypto.randomUUID(),
      ...account,
      addresses: [...discovery.addresses],
      calendars: discovery.calendars.map(({ url, title }) => ({ url, title, shown: true })),
    });
  },

  removeCalendarAccount: (tx: CalendarAccountTx, id: CalendarAccountID) => {
    tx.delete("calendarAccounts", id);
  },

  updateAccountCalendars: (tx: CalendarAccountTx, id: CalendarAccountID, discovery: Discovery) => {
    const stored = tx.get("calendarAccounts", id);
    if (stored === undefined) return;
    const shown = new Map(stored.calendars.map(({ url, shown }) => [url, shown]));
    const calendars: AccountCalendar[] = discovery.calendars.map(({ url, title }) => ({
      url,
      title,
      shown: shown.get(url) ?? true,
    }));
    tx.update("calendarAccounts", id, { calendars, addresses: [...discovery.addresses] });
  },

  setCalendarShown: (tx: CalendarAccountTx, id: CalendarAccountID, url: string, shown: boolean) => {
    const stored = tx.get("calendarAccounts", id);
    if (stored === undefined) return;
    const calendars = stored.calendars.map((calendar) =>
      calendar.url === url ? { ...calendar, shown } : calendar,
    );
    tx.update("calendarAccounts", id, { calendars });
  },
};

export type CalendarAccountActions = Actions<typeof calendarAccountMutators>;

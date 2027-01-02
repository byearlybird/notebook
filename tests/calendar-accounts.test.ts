import { expect, test } from "bun:test";
import { notebookActions, openTestNotebook } from "./testing";

const HOME = "https://caldav.fastmail.com/dav/calendars/user/me/home/";
const WORK = "https://caldav.fastmail.com/dav/calendars/user/me/work/";
const TRIPS = "https://caldav.fastmail.com/dav/calendars/user/me/trips/";

test("discovering again keeps each calendar's switch, shows a new one and drops a removed one", async () => {
  const notebook = await openTestNotebook();
  try {
    const actions = notebookActions(notebook);
    await actions.addCalendarAccount(
      { provider: "fastmail", username: "me@example.com", appPassword: "app-password" },
      {
        calendars: [
          { url: HOME, title: "Home" },
          { url: WORK, title: "Work" },
        ],
        addresses: ["mailto:me@example.com"],
      },
    );
    const [account] = await notebook.query("calendarAccounts");
    if (account === undefined) throw new Error("The account wasn't added");
    await actions.setCalendarShown(account.id, HOME, false);
    await actions.setCalendarShown(account.id, WORK, false);

    await actions.updateAccountCalendars(account.id, {
      calendars: [
        { url: HOME, title: "Home, renamed" },
        { url: TRIPS, title: "Trips" },
      ],
      addresses: ["mailto:me@example.com"],
    });

    expect((await notebook.get("calendarAccounts", account.id))?.calendars).toEqual([
      { url: HOME, title: "Home, renamed", shown: false },
      { url: TRIPS, title: "Trips", shown: true },
    ]);
  } finally {
    await notebook.close();
  }
});

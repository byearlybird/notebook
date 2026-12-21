import { expect, test } from "vite-plus/test";
import { calendarAccountMutators } from "../src/libs/calendar/calendar-account-actions";
import { recordsIn } from "../src/libs/collections";
import type { NotebookSchema } from "../src/records";
import { openTestNotebook } from "./testing";

const { rows } = recordsIn<NotebookSchema>();

const { addCalendarAccount, setCalendarShown, updateAccountCalendars } = calendarAccountMutators;

const HOME = "https://caldav.fastmail.com/dav/calendars/user/me/home/";
const WORK = "https://caldav.fastmail.com/dav/calendars/user/me/work/";
const TRIPS = "https://caldav.fastmail.com/dav/calendars/user/me/trips/";

test("discovering again keeps each calendar's switch, shows a new one and drops a removed one", async () => {
  const notebook = await openTestNotebook();
  const [account] = await notebook.transaction((tx) => {
    addCalendarAccount(
      tx,
      { provider: "fastmail", username: "me@example.com", appPassword: "app-password" },
      {
        calendars: [
          { url: HOME, title: "Home" },
          { url: WORK, title: "Work" },
        ],
        addresses: ["mailto:me@example.com"],
      },
    );
    return rows(tx, "calendarAccounts");
  });
  if (account === undefined) throw new Error("The account wasn't added");

  await notebook.transaction((tx) => {
    setCalendarShown(tx, account.id, HOME, false);
    setCalendarShown(tx, account.id, WORK, false);
    updateAccountCalendars(tx, account.id, {
      calendars: [
        { url: HOME, title: "Home, renamed" },
        { url: TRIPS, title: "Trips" },
      ],
      addresses: ["mailto:me@example.com"],
    });
  });
  expect((await notebook.get("calendarAccounts", account.id))?.calendars).toEqual([
    { url: HOME, title: "Home, renamed", shown: false },
    { url: TRIPS, title: "Trips", shown: true },
  ]);
  await notebook.close();
});

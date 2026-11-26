import { flushSaves } from "@studio/app";
import { mountApp } from "@studio/app/mount";
import "./index.css";
import { App } from "./app/app";
import { readLaunchCalendars } from "./calendar/calendar-store";
import { NOTEBOOK_APP, openNotebook } from "./db";
import { platform } from "#platform";

mountApp({
  app: NOTEBOOK_APP,
  // A calendar read never rejects: a failure is a state Settings shows.
  open: async () => {
    const [client] = await Promise.all([openNotebook(), readLaunchCalendars()]);
    return client;
  },
  children: <App />,
});

platform.onLeave(flushSaves);

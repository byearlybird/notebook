import { mountRoot } from "@studio/app/mount";
import "./index.css";
import { App } from "./app/app";
import { readLaunchCalendars } from "./calendar/calendar-store";
import { openAtLaunch } from "./client";

const render = mountRoot();
// The database opens while the calendars are read, not after.
openAtLaunch();
// The first render waits for the calendars. A calendar read never rejects: a failure is a
// state Settings shows.
void readLaunchCalendars().then(() => render(<App />));

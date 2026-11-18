import { flushSaves } from "@studio/app";
import { mountApp } from "@studio/app/mount";
import { getCurrentWindow } from "@tauri-apps/api/window";
import "./index.css";
import { App } from "./app/app";
import { readLaunchCalendars } from "./calendar/calendar-store";
import { NOTEBOOK_APP, openNotebook } from "./db";

mountApp({
  app: NOTEBOOK_APP,
  // A calendar read never rejects: a failure is a state Settings shows.
  open: async () => {
    const [client] = await Promise.all([openNotebook(), readLaunchCalendars()]);
    return client;
  },
  children: <App />,
});

// Closing the window waits for the row being typed in to save; Tauri closes it once this
// settles. The Quit menu item closes the window, so it waits too (src-tauri/src/lib.rs).
void getCurrentWindow().onCloseRequested(flushSaves);

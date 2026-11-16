import { flushSaves } from "@studio/app";
import { mountApp } from "@studio/app/mount";
import { getCurrentWindow } from "@tauri-apps/api/window";
import "./index.css";
import { App } from "./app/app";
import { NOTEBOOK_APP, openNotebook } from "./db";

mountApp({
  app: NOTEBOOK_APP,
  open: openNotebook,
  children: <App />,
});

// Closing the window waits for the row being typed in to save; Tauri closes it once this
// settles. The Quit menu item closes the window, so it waits too (src-tauri/src/lib.rs).
void getCurrentWindow().onCloseRequested(flushSaves);

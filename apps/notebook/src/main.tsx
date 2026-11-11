import { mountApp } from "@studio/app/mount";
import "./index.css";
import { App } from "./app/app";
import { NOTEBOOK_APP, openNotebook } from "./db";

mountApp({
  app: NOTEBOOK_APP,
  open: openNotebook,
  children: <App />,
});

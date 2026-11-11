import "./index.css";

import { mountApp } from "@studio/app/mount";
import { App } from "./app/app";
import { openPlates, PLATES_APP } from "./db";

mountApp({ app: PLATES_APP, open: openPlates, children: <App /> });

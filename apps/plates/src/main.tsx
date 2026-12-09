import "./index.css";

import { mountRoot } from "@studio/app/mount";
import { registerServiceWorker } from "@studio/app/pwa";
import { App } from "./app/app";

registerServiceWorker();
mountRoot()(<App />);

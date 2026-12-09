import { mountRoot } from "@studio/app/mount";
import { registerServiceWorker } from "@studio/app/pwa";
import "./index.css";
import { App } from "./app/app";
import { openAtLaunch } from "./client";

registerServiceWorker();
const render = mountRoot();
openAtLaunch();
render(<App />);

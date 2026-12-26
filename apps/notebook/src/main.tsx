import { registerServiceWorker } from "@studio/app";
import { mountRoot } from "@studio/app/mount";
import { App } from "./app/app";
import { openAtLaunch } from "./client";

if (process.env.NODE_ENV === "production") void registerServiceWorker();
const render = mountRoot();
openAtLaunch();
render(<App />);

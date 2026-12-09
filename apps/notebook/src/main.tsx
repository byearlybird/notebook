import { mountRoot } from "@studio/app/mount";
import "./index.css";
import { App } from "./app/app";
import { openAtLaunch } from "./client";

const render = mountRoot();
openAtLaunch();
render(<App />);

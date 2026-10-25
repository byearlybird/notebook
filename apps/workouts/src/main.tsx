import "./index.css";

import { NotFound, ReadFailed } from "@studio/app";
import { mountApp } from "@studio/app/mount";
import { createRouter } from "@tanstack/react-router";
import { openWorkouts, WORKOUTS_APP } from "./db";
import { routeTree } from "./routeTree.gen";

const router = createRouter({
  routeTree,
  defaultNotFoundComponent: NotFound,
  defaultErrorComponent: () => <ReadFailed app={WORKOUTS_APP} />,
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

mountApp({ app: WORKOUTS_APP, open: openWorkouts, router });

import { NotFound, ReadFailed } from "@studio/app";
import { mountApp } from "@studio/app/mount";
import { createRouter } from "@tanstack/react-router";
import "./index.css";
import { MEALS_APP, openMeals } from "./db";
import { routeTree } from "./routeTree.gen";

const router = createRouter({
  routeTree,
  defaultNotFoundComponent: NotFound,
  defaultErrorComponent: () => <ReadFailed app={MEALS_APP} />,
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

mountApp({ app: MEALS_APP, open: openMeals, router });

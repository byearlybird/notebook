import { NotFound, ReadFailed } from "@studio/app";
import { mountApp } from "@studio/app/mount";
import { createRouter } from "@tanstack/react-router";
import "./index.css";
import { BUDGET_APP, openBudget } from "./db";
import { routeTree } from "./routeTree.gen";

const router = createRouter({
  routeTree,
  defaultNotFoundComponent: NotFound,
  defaultErrorComponent: () => <ReadFailed app={BUDGET_APP} />,
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

mountApp({ app: BUDGET_APP, open: openBudget, router });

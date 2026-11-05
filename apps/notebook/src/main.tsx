import { mountApp } from "@studio/app/mount";
import { createRouter } from "@tanstack/react-router";
import "./index.css";
import { NOTEBOOK_APP, openNotebook } from "./db";
import { routeTree } from "./routeTree.gen";

const router = createRouter({
  routeTree,
  defaultNotFoundComponent: () => <p className="p-6 text-sm">This page doesn't exist.</p>,
  // Shown in place of the tab, with the navigation still there to leave it. Mostly a read
  // that useLiveQuery throws; React logs every error a boundary catches, so this only shows it.
  defaultErrorComponent: () => (
    <p role="alert" className="p-6 text-sm">
      Couldn't read your notebook. Reload to try again.
    </p>
  ),
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

mountApp({
  app: NOTEBOOK_APP,
  open: openNotebook,
  router,
});

import "./index.css";

import { openWorkouts } from "./db.ts";
import { NotFound } from "./page/not-found.tsx";
import { Page } from "./page/page.tsx";
import { BackButton, PageHeader } from "./page/page-header.tsx";
import { StarlingProvider } from "@byearlybird/starling-react";
import { registerServiceWorker } from "@studio/app/pwa";
import { createRouter, RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { routeTree } from "./routeTree.gen.ts";

registerServiceWorker();

const router = createRouter({
  routeTree,
  defaultNotFoundComponent: NotFound,
  // Mostly a failed read from this device's storage, thrown by useLiveQuery. React logs
  // every error a boundary catches, so this only shows it.
  defaultErrorComponent: () => (
    <Page>
      <PageHeader title="Something went wrong" leading={<BackButton fallbackHref="/" />} />
      <p role="alert" className="text-danger">
        Couldn't read your routines and workouts. Reload to try again.
      </p>
    </Page>
  ),
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

const root = createRoot(document.getElementById("root")!);

// The data stays open for the page's life
openWorkouts().then(
  (starling) => {
    root.render(
      <StrictMode>
        <StarlingProvider starling={starling}>
          <RouterProvider router={router} />
        </StarlingProvider>
      </StrictMode>,
    );
  },
  (error: unknown) => {
    console.error("Could not open workouts data", error);
    root.render(<p className="p-6">Could not open your workouts. Reload to try again.</p>);
  },
);

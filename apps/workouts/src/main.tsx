import "./index.css";
import "./pwa";

import { openWorkouts } from "$lib/db/db";
import { NotFound } from "$lib/components/page/not-found";
import { StarlingProvider } from "@byearlybird/starling-react";
import { createRouter, RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { routeTree } from "./routeTree.gen";

const router = createRouter({
  routeTree,
  defaultNotFoundComponent: NotFound,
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

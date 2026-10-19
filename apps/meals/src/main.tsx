import { StarlingProvider } from "@byearlybird/starling-react";
import { registerServiceWorker } from "@studio/app/pwa";
import { createRouter, RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import { openMeals } from "./db.ts";
import { NotFound } from "./page/not-found.tsx";
import { BackButton, PageHeader } from "./page/page-header.tsx";
import { Page } from "./page/page.tsx";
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
        Couldn't read your recipes. Reload to try again.
      </p>
    </Page>
  ),
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

const element = document.getElementById("root");
if (!element) throw new Error("Missing #root element");
const root = createRoot(element);

// The recipes stay open for the page's life; the session decides when they sync.
openMeals().then(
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
    console.error("Could not open the recipes", error);
    root.render(<p className="p-6 text-body">Could not open your recipes. Reload to try again.</p>);
  },
);

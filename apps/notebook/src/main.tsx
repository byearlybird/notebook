import { ClientProvider } from "@byearlybird/starling-react";
import { registerServiceWorker } from "@studio/app/pwa";
import { createRouter, RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import { openNotebook } from "./db";
import { pinWeekEntries } from "./entries/pin-week-entries";
import { routeTree } from "./routeTree.gen";

registerServiceWorker();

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

const element = document.getElementById("root");
if (!element) throw new Error("Missing #root element");
const root = createRoot(element);

// The notebook stays open for the page's life; its session decides when it syncs.
openNotebook().then(
  async (client) => {
    // Before the first render, so no view shows a week entry on its week's
    // Sunday. If it fails they show there unpinned, and the next open retries.
    await pinWeekEntries(client.space).catch((error: unknown) => {
      console.error("Could not pin the notebook's week entries", error);
    });
    root.render(
      <StrictMode>
        <ClientProvider client={client}>
          <RouterProvider router={router} />
        </ClientProvider>
      </StrictMode>,
    );
  },
  (error: unknown) => {
    console.error("Could not open the notebook", error);
    root.render(<p className="p-6 text-sm">Could not open your notebook. Reload to try again.</p>);
  },
);

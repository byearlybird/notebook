import type { Client } from "@byearlybird/starling-client";
import { ClientProvider } from "@byearlybird/starling-react";
import { IconContext } from "@phosphor-icons/react";
import { RouterProvider } from "@tanstack/react-router";
import type { AnyRouter } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import type { AppIdentity } from "./app-identity";
import { registerServiceWorker } from "./pwa";

/** Icons default to 24px; a container or class sizes one where it needs another size. */
const ICONS = { size: 24 };

/**
 * Starts an app from its `main.tsx`: registers the service worker, opens its
 * client and renders `router` under it in `#root`, or says the data couldn't be
 * opened. The client stays open for the page's life; its session decides when
 * it syncs. Its own entry, `@studio/app/mount`, for the same reason as `pwa`.
 */
export function mountApp({
  app,
  open,
  router,
}: {
  app: AppIdentity;
  /** Opens the app's client, and anything the first render must wait for. */
  open: () => Promise<Client>;
  router: AnyRouter;
}): void {
  registerServiceWorker();
  const element = document.getElementById("root");
  if (!element) throw new Error("Missing #root element");
  const root = createRoot(element);

  open().then(
    (client) => {
      root.render(
        <StrictMode>
          <IconContext.Provider value={ICONS}>
            <ClientProvider client={client}>
              <RouterProvider router={router} />
            </ClientProvider>
          </IconContext.Provider>
        </StrictMode>,
      );
    },
    (error: unknown) => {
      console.error(`Could not open the ${app.data}`, error);
      root.render(
        <p className="p-6 text-body">Could not open your {app.data}. Reload to try again.</p>,
      );
    },
  );
}

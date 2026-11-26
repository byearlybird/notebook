import { StorageInUseError } from "@byearlybird/starling-client";
import type { Client } from "@byearlybird/starling-client";
import { ClientProvider } from "@byearlybird/starling-react";
import { IconContext } from "@phosphor-icons/react";
import { Button } from "@studio/ui";
import { StrictMode } from "react";
import type { ReactNode } from "react";
import { createRoot } from "react-dom/client";
import type { AppIdentity } from "./app-identity";

/** Icons default to 24px; a container or class sizes one where it needs another size. */
const ICONS = { size: 24 };

/**
 * Starts an app from its `main.tsx`: opens its client and renders `children`
 * under it in `#root`, or says the data couldn't be opened. The client stays
 * open for the page's life; its session decides when it syncs.
 */
export function mountApp({
  app,
  open,
  children,
}: {
  app: AppIdentity;
  /** Opens the app's client, and anything the first render must wait for. */
  open: () => Promise<Client>;
  children: ReactNode;
}): void {
  const element = document.getElementById("root");
  if (!element) throw new Error("Missing #root element");
  const root = createRoot(element);
  document.addEventListener("contextmenu", keepSystemMenuToText);

  open().then(
    (client) => {
      root.render(
        <StrictMode>
          <IconContext.Provider value={ICONS}>
            <ClientProvider client={client}>{children}</ClientProvider>
          </IconContext.Provider>
        </StrictMode>,
      );
    },
    (error: unknown) => {
      console.error(`Could not open the ${app.data}`, error);
      root.render(
        <div role="alert" className="flex flex-col items-start gap-3 p-6 text-body">
          <p>Could not open your {app.data}.</p>
          {error instanceof StorageInUseError && <p className="text-caption">{error.message}</p>}
          {/* Loading the page again opens the data afresh */}
          <Button size="sm" intent="secondary" onClick={() => window.location.reload()}>
            Try again
          </Button>
        </div>,
      );
    },
  );
}

/**
 * A right-click anywhere else would open the webview's own menu, which offers
 * to reload the page. Where there is text to act on, a field or a selection,
 * the system's menu stays: it holds cut, copy, paste and spelling.
 */
function keepSystemMenuToText(event: MouseEvent): void {
  const onField =
    event.target instanceof Element &&
    event.target.closest("input, textarea, [contenteditable]") !== null;
  const selection = document.getSelection();
  const hasSelection = selection !== null && !selection.isCollapsed;
  if (!onField && !hasSelection) event.preventDefault();
}

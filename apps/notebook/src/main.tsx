import { ClientProvider } from "@byearlybird/starling-react";
import { registerServiceWorker } from "@studio/app/pwa";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import { App } from "./app.tsx";
import { openNotebook } from "./db.ts";
import { pinWeekEntries } from "./entries/pin-week-entries.ts";

registerServiceWorker();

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
          <App />
        </ClientProvider>
      </StrictMode>,
    );
  },
  (error: unknown) => {
    console.error("Could not open the notebook", error);
    root.render(<p className="p-6 text-sm">Could not open your notebook. Reload to try again.</p>);
  },
);

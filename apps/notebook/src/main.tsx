import { StarlingProvider } from "@byearlybird/starling-react";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import "./pwa.ts";
import { App } from "./App.tsx";
import { openNotebook } from "./db.ts";

const element = document.getElementById("root");
if (!element) throw new Error("Missing #root element");
const root = createRoot(element);

// The notebook stays open for the page's life; its session decides when it syncs.
openNotebook().then(
  (starling) => {
    root.render(
      <StrictMode>
        <StarlingProvider starling={starling}>
          <App />
        </StarlingProvider>
      </StrictMode>,
    );
  },
  (error: unknown) => {
    console.error("Could not open the notebook", error);
    root.render(<p className="p-6 text-sm">Could not open your notebook. Reload to try again.</p>);
  },
);

import { StarlingProvider } from "@byearlybird/starling-react";
import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import "./pwa.ts";
import { openMeals } from "./db.ts";
import { router } from "./router.tsx";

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

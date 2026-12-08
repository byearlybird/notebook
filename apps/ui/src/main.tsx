import { IconContext } from "@phosphor-icons/react";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import { App } from "./app";

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element");

createRoot(root).render(
  <StrictMode>
    {/* As in the apps' `mountRoot`. */}
    <IconContext.Provider value={{ size: 24 }}>
      <App />
    </IconContext.Provider>
  </StrictMode>,
);

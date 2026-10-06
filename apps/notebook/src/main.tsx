import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import { App } from "./App.tsx";
import { watchStoredEntries } from "./entries/entry-collection.ts";

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element");

const stopWatching = watchStoredEntries();
import.meta.hot?.dispose(stopWatching);

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

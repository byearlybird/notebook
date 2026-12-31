import { IconContext } from "@phosphor-icons/react";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/app";
import { openAtLaunch } from "./client";
import { startKeyboardAvoidance } from "./shared/keyboard-inset";
import { platform } from "./platform/platform";

const ICONS = { size: 24 };

platform.startUpdates();
const element = document.getElementById("root");
if (!element) throw new Error("Missing #root element");
document.addEventListener("contextmenu", keepSystemMenuToText);
startKeyboardAvoidance();
openAtLaunch();
createRoot(element).render(
  <StrictMode>
    <IconContext.Provider value={ICONS}>
      <App />
    </IconContext.Provider>
  </StrictMode>,
);

/** Away from text, the browser's own menu offers to reload the page. */
function keepSystemMenuToText(event: MouseEvent): void {
  const onField =
    event.target instanceof Element &&
    event.target.closest("input, textarea, [contenteditable]") !== null;
  const selection = document.getSelection();
  const hasSelection = selection !== null && !selection.isCollapsed;
  if (!onField && !hasSelection) event.preventDefault();
}

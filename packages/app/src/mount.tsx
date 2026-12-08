import { IconContext } from "@phosphor-icons/react";
import { StrictMode } from "react";
import type { ReactNode } from "react";
import { createRoot } from "react-dom/client";

/** Icons default to 24px; a container or class sizes one where it needs another size. */
const ICONS = { size: 24 };

/**
 * Starts a page in `#root` and returns what renders into it, with what every app's page has:
 * the icons' default size, and the system's menu kept to text. An app calls it from its
 * `main.tsx`.
 */
export function mountRoot(): (children: ReactNode) => void {
  const element = document.getElementById("root");
  if (!element) throw new Error("Missing #root element");
  const root = createRoot(element);
  document.addEventListener("contextmenu", keepSystemMenuToText);
  return (children) =>
    root.render(
      <StrictMode>
        <IconContext.Provider value={ICONS}>{children}</IconContext.Provider>
      </StrictMode>,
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

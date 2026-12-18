import { IconContext } from "@phosphor-icons/react";
import { StrictMode } from "react";
import type { ReactNode } from "react";
import { createRoot } from "react-dom/client";

const ICONS = { size: 24 };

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

/** Away from text, the browser's own menu offers to reload the page. */
function keepSystemMenuToText(event: MouseEvent): void {
  const onField =
    event.target instanceof Element &&
    event.target.closest("input, textarea, [contenteditable]") !== null;
  const selection = document.getSelection();
  const hasSelection = selection !== null && !selection.isCollapsed;
  if (!onField && !hasSelection) event.preventDefault();
}

/** How a list shows its tasks: rows under status headings, or a board with a column per status. */
export type View = "list" | "board";

const KEY = "tasks:view";

/** The view lists open in on this device; the list until a board is chosen, or if the stored value is neither. */
export function getView(): View {
  return localStorage.getItem(KEY) === "board" ? "board" : "list";
}

export function setView(view: View) {
  localStorage.setItem(KEY, view);
}

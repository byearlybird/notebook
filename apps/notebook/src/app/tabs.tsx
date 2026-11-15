import { CalendarCheckIcon, HouseIcon, ListChecksIcon } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { openTab } from "./router";
import type { TabName } from "./router";

type TabItem = { tab: TabName; label: string; icon: ReactNode };

/** The tabs for the notebook's own views: the tab bar on a phone, the sidebar's nav on a wide screen. */
export const VIEW_TABS: readonly TabItem[] = [
  { tab: "home", label: "Home", icon: <HouseIcon /> },
  { tab: "tasks", label: "Tasks", icon: <ListChecksIcon /> },
  { tab: "habits", label: "Habits", icon: <CalendarCheckIcon /> },
];

/** A tab's button, for a nav item's `render`: a click switches to the tab. */
export function tabButton(tab: TabName) {
  return <button type="button" onClick={() => openTab(tab)} />;
}

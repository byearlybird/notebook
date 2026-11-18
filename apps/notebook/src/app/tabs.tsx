import { useStore } from "@nanostores/react";
import { CalendarCheckIcon, HouseIcon, ListChecksIcon } from "@phosphor-icons/react";
import { useState } from "react";
import type { ReactElement, ReactNode } from "react";
import { useNotebookSpace } from "../entries/use-notebook";
import { $tab, openTab } from "./router";
import type { TabName } from "./router";

type TabItem = { tab: TabName; label: string; icon: ReactNode };

/** The tabs for the notebook's own views: the tab bar on a phone, the sidebar's nav on a wide screen. */
export const VIEW_TABS: readonly TabItem[] = [
  { tab: "home", label: "Home", icon: <HouseIcon /> },
  { tab: "tasks", label: "Tasks", icon: <ListChecksIcon /> },
  { tab: "habits", label: "Habits", icon: <CalendarCheckIcon /> },
];

/**
 * The nav marks a tab the moment it's tapped, since `openTab` may read before the page opens,
 * and takes the route's tab again whenever that changes.
 */
export function useTabNav(): {
  markedTab: TabName;
  tabButton: (tab: TabName) => ReactElement;
} {
  const space = useNotebookSpace();
  const routeTab = useStore($tab);
  const [marked, setMarked] = useState({ routeTab, tab: routeTab });
  // Set during render, so a route change shows its tab without a frame's delay.
  if (marked.routeTab !== routeTab) setMarked({ routeTab, tab: routeTab });

  const tabButton = (tab: TabName) => (
    <button
      type="button"
      onClick={() => {
        setMarked({ routeTab, tab });
        openTab(tab, space);
      }}
    />
  );
  return { markedTab: marked.tab, tabButton };
}

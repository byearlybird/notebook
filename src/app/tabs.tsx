import { CalendarCheckIcon, HouseIcon, ListChecksIcon } from "@phosphor-icons/react";
import { useState, useSyncExternalStore } from "react";
import type { ReactElement, ReactNode } from "react";
import { useNotebook } from "../use-notebook";
import { openTab, router, shownTab } from "./router";
import type { TabName } from "./router";

type TabItem = { tab: TabName; label: string; icon: ReactNode };

export const VIEW_TABS: readonly TabItem[] = [
  { tab: "home", label: "Home", icon: <HouseIcon /> },
  { tab: "tasks", label: "Tasks", icon: <ListChecksIcon /> },
  { tab: "habits", label: "Habits", icon: <CalendarCheckIcon /> },
];

/** Marks a tab the moment it's tapped, since `openTab` may read before the page opens. */
export function useTabNav(): {
  markedTab: TabName;
  tabButton: (tab: TabName) => ReactElement;
} {
  const db = useNotebook();
  const routeTab = useSyncExternalStore(router.$view.subscribe, shownTab);
  const [marked, setMarked] = useState({ routeTab, tab: routeTab });
  if (marked.routeTab !== routeTab) setMarked({ routeTab, tab: routeTab });

  const tabButton = (tab: TabName) => (
    <button
      type="button"
      onClick={() => {
        setMarked({ routeTab, tab });
        openTab(tab, db);
      }}
    />
  );
  return { markedTab: marked.tab, tabButton };
}

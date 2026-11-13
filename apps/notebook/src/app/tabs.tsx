import { CalendarCheckIcon, HouseIcon, ListChecksIcon, ListIcon } from "@phosphor-icons/react";
import type { MouseEvent, ReactNode } from "react";
import { openTab, ROUTE_PATHS } from "./router";
import type { RouteName } from "./router";
import { SettingsIcon } from "../settings/settings-icon";

export type TabItem = { route: RouteName; label: string; icon: ReactNode };

/** The tabs for the notebook's own views: the tab bar on a phone, the sidebar's nav on a wide screen. */
export const VIEW_TABS: readonly TabItem[] = [
  { route: "home", label: "Home", icon: <HouseIcon /> },
  { route: "tasks", label: "Tasks", icon: <ListChecksIcon /> },
  { route: "habits", label: "Habits", icon: <CalendarCheckIcon /> },
];

/**
 * Last in the phone's tab bar, holding Settings. A wide screen has no such tab:
 * the sidebar's Settings opens them in a sheet, or is current while on /more.
 */
export const MORE_TAB: TabItem = {
  route: "more",
  label: "More",
  icon: (
    <SettingsIcon>
      <ListIcon />
    </SettingsIcon>
  ),
};

/** What makes an anchor a tab's link: its URL, and a click that switches tab in the app. */
export function tabLinkProps(route: RouteName) {
  return {
    href: ROUTE_PATHS[route],
    onClick: (event: MouseEvent<HTMLAnchorElement>) => {
      // A modified click (open in a new tab, say) stays the browser's own.
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        return;
      }
      event.preventDefault();
      openTab(route);
    },
  };
}

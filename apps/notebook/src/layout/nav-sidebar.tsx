import { SidebarNav, SidebarNavItem } from "@studio/ui";
import { Link, useMatchRoute } from "@tanstack/react-router";
import { SETTINGS_TAB, VIEW_TABS } from "./tabs";
import type { TabItem } from "./tabs";

/** Wide-screen navigation between the tabs, in place of the phone's tab bar, with Settings at its foot. */
export function NavSidebar() {
  const matchRoute = useMatchRoute();

  const item = ({ to, label, icon }: TabItem) => (
    <SidebarNavItem
      key={to}
      active={matchRoute({ to }) !== false}
      render={<Link to={to} replace />}
    >
      {icon}
      {label}
    </SidebarNavItem>
  );

  return (
    <SidebarNav className="h-full w-60 shrink-0 border-r border-border bg-surface px-3 pt-4 pb-6 max-lg:hidden">
      <div className="flex flex-1 flex-col gap-1">{VIEW_TABS.map(item)}</div>
      <div className="border-t border-border pt-3">{item(SETTINGS_TAB)}</div>
    </SidebarNav>
  );
}

import { MagnifyingGlassIcon } from "@phosphor-icons/react";
import { SidebarNav, SidebarNavItem } from "@studio/ui";
import { Link, useMatchRoute } from "@tanstack/react-router";
import { SETTINGS_TAB, VIEW_TABS } from "./tabs";
import type { TabItem } from "./tabs";
import { shortcutLabel } from "../editor/entry-keys";
import { IS_MAC } from "../is-mac";
import { openSearch, SEARCH_SHORTCUT } from "../search/search-state";

/** Wide-screen navigation between the tabs, in place of the phone's tab bar, with Search under them and Settings at its foot. */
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
      <div className="flex flex-1 flex-col gap-1">
        {VIEW_TABS.map(item)}
        {/* Not a destination, so never current: the fill stays on the tab behind the palette. */}
        <SidebarNavItem render={<button type="button" />} onClick={openSearch}>
          <MagnifyingGlassIcon />
          Search
          <kbd className="ms-auto font-sans text-caption text-text-disabled">
            {shortcutLabel(SEARCH_SHORTCUT, IS_MAC)}
          </kbd>
        </SidebarNavItem>
      </div>
      <div className="border-t border-border pt-3">{item(SETTINGS_TAB)}</div>
    </SidebarNav>
  );
}

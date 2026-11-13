import { useAtom } from "@studio/app";
import { GearIcon, MagnifyingGlassIcon } from "@phosphor-icons/react";
import { SidebarNav, SidebarNavItem } from "@studio/ui";
import { tabLinkProps, VIEW_TABS } from "./tabs";
import type { TabItem } from "./tabs";
import { shortcutLabel } from "../editor/entry-keys";
import { IS_MAC } from "../is-mac";
import { NavPinned } from "./nav-pinned";
import { $route } from "./router";
import { openSearch, SEARCH_SHORTCUT } from "../search/search-state";
import { openSettings } from "../settings/settings-state";
import { SettingsIcon } from "../settings/settings-icon";

/**
 * Navigation between the tabs from a tablet's width up, in place of the phone's
 * tab bar, with Search above them, the pinned entries below them, and Settings
 * at its foot. Between `md` and `lg` the tabs beside it keep their phone layout.
 */
export function NavSidebar() {
  const currentRoute = useAtom($route);

  const item = ({ route, label, icon }: TabItem) => (
    <SidebarNavItem
      key={route}
      active={route === currentRoute}
      render={<a {...tabLinkProps(route)} />}
    >
      {icon}
      {label}
    </SidebarNavItem>
  );

  const settingsLabel = (
    <>
      <SettingsIcon>
        <GearIcon />
      </SettingsIcon>
      Settings
    </>
  );

  return (
    <div className="flex w-60 shrink-0 flex-col border-r border-border bg-surface max-md:hidden">
      <SidebarNav className="min-h-0 flex-1 px-3 pt-4 pb-6">
        <div className="flex flex-col gap-1">
          {/* Not a destination, so never current: the fill stays on the tab behind the palette. */}
          <SidebarNavItem render={<button type="button" />} onClick={openSearch}>
            <MagnifyingGlassIcon />
            Search
            <kbd className="ms-auto font-sans text-caption text-text-disabled">
              {shortcutLabel(SEARCH_SHORTCUT, IS_MAC)}
            </kbd>
          </SidebarNavItem>
          {VIEW_TABS.map(item)}
        </div>
        <div className="-mx-3 mt-6 min-h-0 flex-1 overflow-y-auto px-3">
          <NavPinned />
        </div>
        <div className="border-t border-border pt-3">
          {currentRoute === "more" ? (
            // The phone's More tab, reached here by rotating a phone or widening the window,
            // already shows Settings: the item is current, not a second copy in the sheet.
            <SidebarNavItem active render={<a {...tabLinkProps("more")} />}>
              {settingsLabel}
            </SidebarNavItem>
          ) : (
            // Opens the settings sheet over the tab, so, like Search, it is not current.
            <SidebarNavItem
              render={<button type="button" />}
              aria-haspopup="dialog"
              onClick={openSettings}
            >
              {settingsLabel}
            </SidebarNavItem>
          )}
        </div>
      </SidebarNav>
    </div>
  );
}

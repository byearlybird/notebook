import { useStore } from "@nanostores/react";
import { GearIcon, MagnifyingGlassIcon } from "@phosphor-icons/react";
import { ResizeHandle, SidebarNav, SidebarNavItem } from "@studio/ui";
import { useState } from "react";
import { tabButton, VIEW_TABS } from "./tabs";
import { shortcutLabel } from "../editor/entry-keys";
import { NavPinned } from "./nav-pinned";
import { $tab } from "./router";
import { openSearch, SEARCH_SHORTCUT } from "../search/search-state";
import { openSettings } from "../settings/settings-state";
import { SettingsIcon } from "../settings/settings-icon";

// Per device, like the pinned list's collapse: the room it takes is about this screen.
const WIDTH_KEY = "notebook.nav-sidebar-width";
const DEFAULT_WIDTH_PX = 240;
const MIN_WIDTH_PX = 200;
const MAX_WIDTH_PX = 400;

function readWidthPx(): number {
  const stored = Number(localStorage.getItem(WIDTH_KEY));
  if (!Number.isFinite(stored) || stored === 0) return DEFAULT_WIDTH_PX;
  return Math.min(MAX_WIDTH_PX, Math.max(MIN_WIDTH_PX, stored));
}

/**
 * Navigation between the tabs from a tablet's width up, in place of the phone's
 * tab bar, with Search above them, the pinned entries below them, and Settings
 * at its foot. Between `md` and `lg` the tabs beside it keep their phone layout.
 * Its right edge drags it wider or narrower.
 */
export function NavSidebar() {
  const currentTab = useStore($tab);
  const [widthPx, setWidthPx] = useState(readWidthPx);
  const resize = (next: number) => {
    setWidthPx(next);
    localStorage.setItem(WIDTH_KEY, String(next));
  };

  return (
    <div
      style={{ width: widthPx }}
      className="relative flex shrink-0 flex-col border-r border-border bg-surface max-md:hidden"
    >
      {/* Room for the Mac app's traffic lights, drawn over its hidden title bar
          (tauri.conf.json), and where its window is dragged from. */}
      <div data-tauri-drag-region className="h-7 shrink-0" />
      <SidebarNav className="min-h-0 flex-1 px-3 pt-2 pb-6">
        <div className="flex flex-col gap-1">
          {/* Not a destination, so never current: the fill stays on the tab behind the palette. */}
          <SidebarNavItem render={<button type="button" />} onClick={openSearch}>
            <MagnifyingGlassIcon />
            Search
            <kbd className="ms-auto font-sans text-caption text-text-disabled">
              {shortcutLabel(SEARCH_SHORTCUT)}
            </kbd>
          </SidebarNavItem>
          {VIEW_TABS.map(({ tab, label, icon }) => (
            <SidebarNavItem key={tab} active={tab === currentTab} render={tabButton(tab)}>
              {icon}
              {label}
            </SidebarNavItem>
          ))}
        </div>
        <div className="-mx-3 mt-6 min-h-0 flex-1 overflow-y-auto px-3">
          <NavPinned />
        </div>
        <div className="border-t border-border pt-3">
          {/* Opens the settings sheet over the tab, so, like Search, it is not current. */}
          <SidebarNavItem
            render={<button type="button" />}
            aria-haspopup="dialog"
            onClick={openSettings}
          >
            <SettingsIcon>
              <GearIcon />
            </SettingsIcon>
            Settings
          </SidebarNavItem>
        </div>
      </SidebarNav>
      <ResizeHandle
        label="Resize sidebar"
        widthPx={widthPx}
        minWidthPx={MIN_WIDTH_PX}
        maxWidthPx={MAX_WIDTH_PX}
        defaultWidthPx={DEFAULT_WIDTH_PX}
        onWidthChange={resize}
      />
    </div>
  );
}

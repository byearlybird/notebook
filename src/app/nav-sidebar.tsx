import { SearchIcon, SettingsIcon as GearIcon } from "lucide-react";
import { Button, ResizeHandle, SidebarNav, SidebarNavGroup, SidebarNavItem } from "@byearlybird/ui";
import { useState } from "react";
import { useTabNav, VIEW_TABS } from "./tabs";
import { shortcutLabel } from "../libs/entries/entry-keys";
import { NavPinned } from "./nav-pinned";
import { NotebookMenu } from "../notebooks/notebook-switcher";
import { openSearch, SEARCH_SHORTCUT } from "../search/search-state";
import { openSettings } from "../settings/settings-state";
import { SettingsIcon } from "../settings/settings-icon";

const WIDTH_KEY = "notebook.nav-sidebar-width";
const DEFAULT_WIDTH_PX = 240;
const MIN_WIDTH_PX = 200;
const MAX_WIDTH_PX = 400;

function readWidthPx(): number {
  const stored = Number(localStorage.getItem(WIDTH_KEY));
  if (!Number.isFinite(stored) || stored === 0) return DEFAULT_WIDTH_PX;
  return Math.min(MAX_WIDTH_PX, Math.max(MIN_WIDTH_PX, stored));
}

export function NavSidebar() {
  const { markedTab, tabButton } = useTabNav();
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
      {/* Space above the nav. With half a nav item's height, it lines the first row up with the
          columns, which `md:pt-5` in app.tsx sets: change one with the others. */}
      <div className="h-8 shrink-0 pointer-coarse:h-6.5" />
      <SidebarNav className="min-h-0 flex-1 px-3 pt-2 pb-6">
        <SidebarNavGroup>
          <SidebarNavItem render={<button type="button" />} onClick={openSearch}>
            <SearchIcon />
            Search
            <kbd className="ms-auto font-sans text-caption text-text-disabled">
              {shortcutLabel(SEARCH_SHORTCUT)}
            </kbd>
          </SidebarNavItem>
          {VIEW_TABS.map(({ tab, label, icon }) => (
            <SidebarNavItem key={tab} active={tab === markedTab} render={tabButton(tab)}>
              {icon}
              {label}
            </SidebarNavItem>
          ))}
        </SidebarNavGroup>
        <div className="-mx-3 mt-6 min-h-0 flex-1 overflow-y-auto px-3">
          <NavPinned />
        </div>
        <div className="flex items-center gap-1 border-t border-border pt-3">
          <div className="min-w-0 flex-1">
            <NotebookMenu />
          </div>
          <Button intent="ghost" size="icon" aria-haspopup="dialog" onClick={openSettings}>
            {/* Not an aria-label, which would hide the icon's "needs attention". */}
            <span className="sr-only">Settings</span>
            <SettingsIcon>
              <GearIcon />
            </SettingsIcon>
          </Button>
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

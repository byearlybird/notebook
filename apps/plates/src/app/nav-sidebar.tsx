import { GearIcon, PlusIcon } from "@phosphor-icons/react";
import { Button, SidebarNav, SidebarNavItem } from "@byearlybird/ui";
import { VIEWS } from "./views";
import type { View } from "./views";

export function NavSidebar({
  view,
  onViewChange,
  onLog,
  onOpenSettings,
}: {
  view: View;
  onViewChange: (view: View) => void;
  onLog: () => void;
  onOpenSettings: () => void;
}) {
  return (
    <div className="flex w-60 shrink-0 flex-col border-r border-border bg-surface px-3 pt-(--safe-top) pb-4">
      {/* As tall as the page's top bar, so the nav starts level with the page's title */}
      <p className="flex h-12 shrink-0 items-center px-3 font-title text-heading">Plates</p>
      <Button className="mt-1 mb-4 justify-start px-4" onClick={onLog}>
        <PlusIcon weight="bold" />
        Log food
      </Button>
      <SidebarNav className="min-h-0 flex-1">
        <div className="flex flex-1 flex-col gap-1">
          {VIEWS.map(({ view: item, label, icon: Icon }) => (
            <SidebarNavItem
              key={item}
              active={item === view}
              render={<button type="button" />}
              onClick={() => onViewChange(item)}
            >
              <Icon />
              {label}
            </SidebarNavItem>
          ))}
        </div>
        <div className="border-t border-border pt-3">
          {/* Opens a sheet over the view, so it's never the current item */}
          <SidebarNavItem
            render={<button type="button" />}
            aria-haspopup="dialog"
            onClick={onOpenSettings}
          >
            <GearIcon />
            Settings
          </SidebarNavItem>
        </div>
      </SidebarNav>
    </div>
  );
}

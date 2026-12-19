import { MagnifyingGlassIcon } from "@phosphor-icons/react";
import { useStore } from "@nanostores/react";
import { Button, TabBar, TabBarItem } from "@byearlybird/ui";
import { useTabNav, VIEW_TABS } from "./tabs";
import { $keyboardInsetPx } from "../shared/keyboard-inset";
import { openSearch } from "../search/search-state";

export function TabNav() {
  const { markedTab, tabButton } = useTabNav();
  const keyboardInsetPx = useStore($keyboardInsetPx);
  if (keyboardInsetPx > 0) return null;

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30 flex items-center justify-between gap-3 px-4 pb-(--tab-bar-bottom) md:hidden">
      <div className="pointer-events-auto min-w-0 flex-1">
        <TabBar>
          {VIEW_TABS.map((item) => (
            <TabBarItem key={item.tab} active={item.tab === markedTab} render={tabButton(item.tab)}>
              {item.icon}
              {item.label}
            </TabBarItem>
          ))}
        </TabBar>
      </div>
      <Button
        intent="ghost"
        size="fab"
        aria-label="Search entries"
        aria-haspopup="dialog"
        className="pointer-events-auto rounded-full border border-vellum-edge vellum text-text-muted"
        onClick={openSearch}
      >
        <MagnifyingGlassIcon />
      </Button>
    </div>
  );
}

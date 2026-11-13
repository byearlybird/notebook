import { MagnifyingGlassIcon } from "@phosphor-icons/react";
import { useAtom } from "@studio/app";
import { Button, TabBar, TabBarItem } from "@studio/ui";
import { MORE_TAB, tabLinkProps, VIEW_TABS } from "./tabs";
import { useKeyboardInsetPx } from "../editor/use-keyboard-inset";
import { $route } from "./router";
import { openSearch } from "../search/search-state";

/**
 * The tabs on a phone, floating along the bottom of the screen at the left,
 * with search in a circle of the same glass at the right, so it's a tap away
 * from every tab; a wide screen has the sidebar's nav instead. While a keyboard
 * is up it goes, since the entry toolbar takes that edge and the keyboard
 * covers most of the rest.
 */
export function TabNav() {
  const currentRoute = useAtom($route);
  if (useKeyboardInsetPx() > 0) return null;

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30 flex items-center justify-between gap-3 px-4 pb-(--tab-bar-bottom) md:hidden">
      {/* Takes the width search leaves, so the tabs share it */}
      <div className="pointer-events-auto min-w-0 flex-1">
        <TabBar>
          {[...VIEW_TABS, MORE_TAB].map((item) => (
            <TabBarItem
              key={item.route}
              active={item.route === currentRoute}
              render={<a {...tabLinkProps(item.route)} />}
            >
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

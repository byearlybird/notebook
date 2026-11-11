import { useAtom } from "@studio/app";
import { TabBar, TabBarItem } from "@studio/ui";
import { SETTINGS_TAB, tabLinkProps, VIEW_TABS } from "./tabs";
import { useKeyboardInsetPx } from "../editor/use-keyboard-inset";
import { $route } from "./router";

/**
 * The tabs on a phone, floating along the bottom of the screen; a wide screen
 * has the sidebar's nav instead. While a keyboard is up it goes, since the
 * entry toolbar takes that edge and the keyboard covers most of the rest.
 */
export function TabNav() {
  const currentRoute = useAtom($route);
  if (useKeyboardInsetPx() > 0) return null;

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30 px-4 pb-(--tab-bar-bottom) lg:hidden">
      <TabBar className="pointer-events-auto">
        {[...VIEW_TABS, SETTINGS_TAB].map((item) => (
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
  );
}

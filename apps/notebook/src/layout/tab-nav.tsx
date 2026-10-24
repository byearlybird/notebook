import { TabBar, TabBarItem } from "@studio/ui";
import { SETTINGS_TAB, VIEW_TABS } from "./tabs";
import type { Tab } from "./tabs";
import { useKeyboardInsetPx } from "../editor/use-keyboard-inset";

/**
 * The tabs on a phone, floating along the bottom of the screen; a wide screen
 * has the sidebar's nav instead. While a keyboard is up it goes, since the
 * entry toolbar takes that edge and the keyboard covers most of the rest.
 */
export function TabNav({ tab, onSelectTab }: { tab: Tab; onSelectTab: (tab: Tab) => void }) {
  if (useKeyboardInsetPx() > 0) return null;

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30 px-4 pb-(--tab-bar-bottom) lg:hidden">
      <TabBar className="pointer-events-auto">
        {[...VIEW_TABS, SETTINGS_TAB].map((item) => (
          <TabBarItem
            key={item.tab}
            active={item.tab === tab}
            render={<button type="button" />}
            onClick={() => onSelectTab(item.tab)}
          >
            {item.icon}
            {item.label}
          </TabBarItem>
        ))}
      </TabBar>
    </div>
  );
}

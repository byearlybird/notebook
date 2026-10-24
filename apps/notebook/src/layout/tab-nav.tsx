import { TabBar, TabBarItem } from "@studio/ui";
import { Link, useMatchRoute } from "@tanstack/react-router";
import { SETTINGS_TAB, VIEW_TABS } from "./tabs";
import { useKeyboardInsetPx } from "../editor/use-keyboard-inset";

/**
 * The tabs on a phone, floating along the bottom of the screen; a wide screen
 * has the sidebar's nav instead. While a keyboard is up it goes, since the
 * entry toolbar takes that edge and the keyboard covers most of the rest.
 * Switching tabs replaces the history entry rather than pushing one, as in
 * Workouts, so a tab is never something to swipe back to.
 */
export function TabNav() {
  const matchRoute = useMatchRoute();
  if (useKeyboardInsetPx() > 0) return null;

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30 px-4 pb-(--tab-bar-bottom) lg:hidden">
      <TabBar className="pointer-events-auto">
        {[...VIEW_TABS, SETTINGS_TAB].map((item) => (
          <TabBarItem
            key={item.to}
            active={matchRoute({ to: item.to }) !== false}
            render={<Link to={item.to} replace />}
          >
            {item.icon}
            {item.label}
          </TabBarItem>
        ))}
      </TabBar>
    </div>
  );
}

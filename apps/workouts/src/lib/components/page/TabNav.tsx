import { TabBar, TabBarItem } from "@studio/ui";
import { StackIcon, GearSixIcon, HouseSimpleIcon } from "@phosphor-icons/react";
import { Link, useLocation } from "@tanstack/react-router";

const tabs = [
  { to: "/", label: "Home", icon: <HouseSimpleIcon /> },
  { to: "/library", label: "Routines", icon: <StackIcon /> },
  { to: "/settings", label: "Settings", icon: <GearSixIcon /> },
] as const;

/**
 * Bottom tab bar for the top-level pages. Switching tabs replaces the history entry
 * rather than pushing one, so a tab is never something to swipe back to: from a tab's
 * root, as in a native app, the edge swipe has nowhere to go.
 */
export function TabNav() {
  const pathname = useLocation({ select: (location) => location.pathname });

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-10 px-4 pb-[var(--safe-bottom)]">
      <TabBar className="pointer-events-auto">
        {tabs.map((tab) => (
          <TabBarItem
            key={tab.to}
            active={pathname === tab.to}
            render={<Link to={tab.to} replace />}
          >
            {tab.icon}
            {tab.label}
          </TabBarItem>
        ))}
      </TabBar>
    </div>
  );
}

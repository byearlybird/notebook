import { TabBar, TabBarItem } from "@studio/ui";
import { Link, useMatchRoute } from "@tanstack/react-router";
import { sections } from "./sections.tsx";

/**
 * Bottom tab bar for the top-level pages on phones; desktop has the sidebar instead.
 * Pushed screens have a back button, so it shows only on a section's own page.
 * Switching tabs replaces the history entry rather than pushing one, so a tab is never
 * something to swipe back to: from a tab's root, as in a native app, the edge swipe
 * has nowhere to go.
 */
export function TabNav() {
  const matchRoute = useMatchRoute();
  const current = sections.find((section) => matchRoute({ to: section.to }));
  if (!current) return null;

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-10 px-4 pb-[var(--safe-bottom)] lg:hidden">
      <TabBar className="pointer-events-auto">
        {sections.map((section) => (
          <TabBarItem
            key={section.to}
            active={section === current}
            render={<Link to={section.to} replace />}
          >
            {section.icon}
            {section.label}
          </TabBarItem>
        ))}
      </TabBar>
    </div>
  );
}

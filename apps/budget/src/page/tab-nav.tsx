import { TabBar, TabBarItem } from "@studio/ui";
import { Link, useLocation } from "@tanstack/react-router";
import { sections } from "./sections";

/**
 * The bottom tab bar on phones; desktop has the sidebar instead. It shows only
 * on a section's own page, since pushed screens, such as an account's
 * register, have a back button. Switching tabs replaces the history entry, so
 * a tab is never something to swipe back to.
 */
export function TabNav() {
  const pathname = useLocation({ select: (location) => location.pathname });
  const current = sections.find((section) => section.to === pathname);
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

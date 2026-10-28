import { SidebarSettings } from "../settings/settings-button";
import { SidebarNav, SidebarNavItem } from "@studio/ui";
import { Link, useMatches } from "@tanstack/react-router";
import { sections } from "./sections";

/** Desktop navigation between the sections, in place of the tab bar, above the account and settings. */
export function Sidebar() {
  const matchedRouteIds = useMatches({
    select: (matches) => matches.map((match) => match.routeId),
  });

  return (
    <aside className="flex w-60 shrink-0 flex-col border-r border-border px-4 py-6 max-lg:hidden">
      <SidebarNav className="flex-1 gap-1">
        {sections.map((section) => (
          <SidebarNavItem
            key={section.to}
            active={matchedRouteIds.includes(section.layoutRouteId)}
            render={
              <Link
                to={section.to}
                // The router's own matching would count every path as under "/"
                activeOptions={{ exact: true }}
              />
            }
          >
            {section.icon}
            {section.label}
          </SidebarNavItem>
        ))}
      </SidebarNav>
      <SidebarSettings />
    </aside>
  );
}

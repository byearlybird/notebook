import { SidebarSettings } from "$lib/components/features/settings/settings-button";
import { Link, useMatches } from "@tanstack/react-router";
import { cva } from "class-variance-authority";
import { sections } from "./sections";

const navLinkVariants = cva(
  "flex h-10 items-center gap-3 rounded-control px-4 font-display text-control outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring [&>svg]:size-5",
  {
    variants: {
      active: {
        true: "bg-action text-on-fill",
        false: "text-text-muted hover:bg-surface-hover hover:text-text",
      },
    },
  },
);

/** Desktop navigation between the sections, in place of the tab bar, above the account and settings. */
export function Sidebar() {
  const matchedRouteIds = useMatches({
    select: (matches) => matches.map((match) => match.routeId),
  });

  return (
    <aside className="flex w-60 shrink-0 flex-col border-r border-border px-4 py-6 max-lg:hidden">
      <nav aria-label="Primary" className="flex flex-1 flex-col gap-1">
        {sections.map((section) => {
          const active = matchedRouteIds.includes(section.layoutRouteId);
          return (
            <Link
              key={section.to}
              to={section.to}
              // The router's own matching would count every path as under "/"
              activeOptions={{ exact: true }}
              aria-current={active ? "page" : undefined}
              className={navLinkVariants({ active })}
            >
              {section.icon}
              {section.label}
            </Link>
          );
        })}
      </nav>
      <SidebarSettings />
    </aside>
  );
}

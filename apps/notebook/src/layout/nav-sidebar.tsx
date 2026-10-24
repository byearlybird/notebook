import { Link, useMatchRoute } from "@tanstack/react-router";
import { cva } from "class-variance-authority";
import { SETTINGS_TAB, VIEW_TABS } from "./tabs";
import type { TabItem } from "./tabs";

const navItem = cva(
  "flex h-10 w-full items-center gap-2.5 rounded-control px-3 font-display text-control outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring [&>svg]:size-5",
  {
    variants: {
      active: {
        true: "bg-action text-on-fill",
        false: "text-text-muted hover:bg-surface-hover hover:text-text",
      },
    },
  },
);

/** Wide-screen navigation between the tabs, in place of the phone's tab bar, with Settings at its foot. */
export function NavSidebar() {
  const matchRoute = useMatchRoute();

  const item = ({ to, label, icon }: TabItem) => {
    const active = matchRoute({ to }) !== false;
    return (
      <Link
        key={to}
        to={to}
        replace
        aria-current={active ? "page" : undefined}
        className={navItem({ active })}
      >
        {icon}
        {label}
      </Link>
    );
  };

  return (
    <nav
      aria-label="Primary"
      className="flex h-full w-50 shrink-0 flex-col border-r border-border bg-surface px-3 pt-4 pb-6 max-lg:hidden"
    >
      <div className="flex flex-1 flex-col gap-1">{VIEW_TABS.map(item)}</div>
      <div className="border-t border-border pt-3">{item(SETTINGS_TAB)}</div>
    </nav>
  );
}

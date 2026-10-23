import type { ReactNode } from "react";

/** A tab's title bar on a narrow screen, with its title leading and any actions after. */
export function PageTopBar({ title, actions }: { title: ReactNode; actions?: ReactNode }) {
  return (
    // Sticky so Safari 26, which ignores theme-color in the browser, tints the
    // status bar from this bar's colour rather than the page background.
    <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-1 border-b border-border bg-surface px-1 max-sm:pointer-coarse:px-3 sm:px-4 lg:hidden">
      <h1 className="flex flex-1 items-center font-display text-heading font-semibold">{title}</h1>
      {actions}
    </header>
  );
}

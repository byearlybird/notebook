import type { ReactNode } from "react";

/**
 * Bottom bar for a screen's main actions on phones, within thumb's reach; back
 * navigation lives in PageHeader. Desktop shows the same actions in the header.
 */
export function Toolbar({ children }: { children: ReactNode }) {
  return (
    <div className="fixed inset-x-0 bottom-0 z-10 flex items-center gap-3 border-t border-vellum-edge vellum pt-2 pr-[calc(var(--safe-right)+0.5rem)] pb-[var(--safe-bottom)] pl-[calc(var(--safe-left)+0.5rem)] lg:hidden">
      {children}
    </div>
  );
}

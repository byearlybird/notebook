import { useAccountNeedsAttention } from "@studio/app";
import type { ReactNode } from "react";

/**
 * The icon of what leads to Settings: the sidebar's gear, the phone's More tab.
 * The account panel lives in Settings, so while the account waits on the user
 * it wears a dot, seen from every tab.
 */
export function SettingsIcon({ children }: { children: ReactNode }) {
  const needsAttention = useAccountNeedsAttention();
  return (
    <span className="relative flex [&>svg]:size-5">
      {children}
      {needsAttention ? (
        <>
          <span
            aria-hidden="true"
            className="absolute -top-0.5 -right-1 size-2 rounded-full bg-accent"
          />
          <span className="sr-only">, needs attention</span>
        </>
      ) : null}
    </span>
  );
}

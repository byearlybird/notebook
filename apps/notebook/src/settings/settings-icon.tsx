import { useAccountNeedsAttention } from "@studio/app";
import type { ReactNode } from "react";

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

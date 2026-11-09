import { GearIcon as Settings } from "@phosphor-icons/react";
import { useAccountNeedsAttention } from "@studio/app";

/**
 * The account panel lives in Settings, so while the account waits on the user
 * the tab wears a dot, seen from every other tab.
 */
export function SettingsIcon() {
  const needsAttention = useAccountNeedsAttention();
  return (
    <span className="relative flex [&>svg]:size-5">
      <Settings />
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

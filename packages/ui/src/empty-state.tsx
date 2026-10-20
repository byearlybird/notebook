import type { Icon } from "@phosphor-icons/react";
import type { ReactNode } from "react";

export interface EmptyStateProps {
  icon: Icon;
  title: string;
  detail: ReactNode;
}

/**
 * What a list or screen shows when it has nothing in it: a muted icon over a
 * line of text, never a card. It grows to fill a flex column and centers in it,
 * so as the direct child of a full-height page it sits mid-screen.
 */
export function EmptyState({ icon: IconComponent, title, detail }: EmptyStateProps) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-1 py-12 text-center">
      <IconComponent aria-hidden="true" className="mb-3 size-8 text-text-disabled" />
      <p className="font-display text-subhead text-text">{title}</p>
      <p className="text-text-muted">{detail}</p>
    </div>
  );
}

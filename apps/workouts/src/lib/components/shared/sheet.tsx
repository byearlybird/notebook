import { useIsDesktop } from "$lib/state/use-is-desktop";
import { Drawer, DrawerDescription, DrawerPopup, DrawerTitle } from "@studio/ui";
import { cx } from "class-variance-authority";
import type { ReactNode } from "react";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  /** Pinned below the scrolling content, e.g. a primary action */
  footer?: ReactNode;
  className?: string;
  children?: ReactNode;
};

/** A bottom drawer with the app's safe-area padding; on desktop it slides in from the right. */
export function Sheet({
  open,
  onOpenChange,
  title,
  description,
  footer,
  className,
  children,
}: Props) {
  const isDesktop = useIsDesktop();

  return (
    <Drawer side={isDesktop ? "right" : "bottom"} open={open} onOpenChange={onOpenChange}>
      <DrawerPopup className={cx("pb-[calc(var(--safe-bottom)+2rem)]", className)}>
        <DrawerTitle>{title}</DrawerTitle>
        {description && <DrawerDescription>{description}</DrawerDescription>}
        {children}
        {footer && (
          <div className="sticky -bottom-[calc(var(--safe-bottom)+2rem)] -mx-8 -mb-[calc(var(--safe-bottom)+2rem)] flex gap-3 bg-surface px-8 pt-4 pb-[calc(var(--safe-bottom)+2rem)]">
            {footer}
          </div>
        )}
      </DrawerPopup>
    </Drawer>
  );
}

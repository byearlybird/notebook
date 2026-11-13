import { cx } from "class-variance-authority";
import type { ReactNode } from "react";

import { Drawer, DrawerDescription, DrawerPopup, DrawerTitle } from "./drawer";
import type { DrawerSize } from "./drawer";
import { useIsDesktop } from "./use-is-desktop";

export interface SheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  /** A small control on the title's line, at the end, such as a `SegmentedControl` */
  titleAccessory?: ReactNode;
  description?: ReactNode;
  /** Pinned below the scrolling content, e.g. a primary action */
  footer?: ReactNode;
  /** `large` for a page's worth of content: full height on a phone, wide on desktop. */
  size?: DrawerSize;
  className?: string;
  children?: ReactNode;
}

/** A bottom drawer with the app's safe-area padding; on desktop it slides in from the right. */
export function Sheet({
  open,
  onOpenChange,
  title,
  titleAccessory,
  description,
  footer,
  size,
  className,
  children,
}: SheetProps) {
  const isDesktop = useIsDesktop();

  return (
    <Drawer side={isDesktop ? "right" : "bottom"} open={open} onOpenChange={onOpenChange}>
      <DrawerPopup size={size} className={cx("pb-[calc(var(--safe-bottom)+2rem)]", className)}>
        {titleAccessory ? (
          <div className="flex items-center justify-between gap-4">
            <DrawerTitle className="pe-0">{title}</DrawerTitle>
            {titleAccessory}
          </div>
        ) : (
          <DrawerTitle>{title}</DrawerTitle>
        )}
        {description && <DrawerDescription>{description}</DrawerDescription>}
        {children}
        {footer && (
          <div className="sticky -bottom-[calc(var(--safe-bottom)+2rem)] -mx-(--drawer-padding) -mb-[calc(var(--safe-bottom)+2rem)] flex gap-3 bg-vellum-opaque px-(--drawer-padding) pt-4 pb-[calc(var(--safe-bottom)+2rem)]">
            {footer}
          </div>
        )}
      </DrawerPopup>
    </Drawer>
  );
}

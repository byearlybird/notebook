import type { ReactNode } from "react";

import { Drawer, DrawerPopup, DrawerTitle } from "./drawer";
import type { DrawerSize } from "./drawer";
import { useIsDesktop } from "./use-is-desktop";

export interface SheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  /** A small control on the title's line, at the end, such as a `SegmentedControl` */
  titleAccessory?: ReactNode;
  /** `large` for a page's worth of content: full height on a phone, wide on desktop. */
  size?: DrawerSize;
  /** Full height on a phone, without `large`'s width on desktop, where the side drawer is full height already */
  fullHeight?: boolean;
  children?: ReactNode;
}

/** A bottom drawer with the app's safe-area padding; on desktop it slides in from the right. */
export function Sheet({
  open,
  onOpenChange,
  title,
  titleAccessory,
  size,
  fullHeight = false,
  children,
}: SheetProps) {
  const isDesktop = useIsDesktop();

  return (
    <Drawer side={isDesktop ? "right" : "bottom"} open={open} onOpenChange={onOpenChange}>
      <DrawerPopup
        size={fullHeight && !isDesktop ? "large" : size}
        className="pb-[calc(var(--safe-bottom)+2rem)]"
        header={
          titleAccessory ? (
            <div className="flex items-center justify-between gap-4">
              <DrawerTitle className="pe-0">{title}</DrawerTitle>
              {titleAccessory}
            </div>
          ) : (
            <DrawerTitle>{title}</DrawerTitle>
          )
        }
      >
        {children}
      </DrawerPopup>
    </Drawer>
  );
}

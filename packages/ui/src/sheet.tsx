import type { ReactNode } from "react";

import { Drawer, DrawerPopup, DrawerTitle } from "./drawer";
import type { DrawerSize, DrawerTitleDisplay } from "./drawer";
import { useIsDesktop } from "./use-is-desktop";

export interface SheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  /** A small control at the end of the title's row, such as a `SegmentedControl`; it scrolls away with the title */
  titleAccessory?: ReactNode;
  /** A small control at the start of the top bar, such as a back button in a sheet with screens; it stays put as the content scrolls */
  titleLeading?: ReactNode;
  /** `inline` for a screen opened from another, its title in the top bar beside `titleLeading`; it shows no `titleAccessory`. */
  titleDisplay?: DrawerTitleDisplay;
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
  titleLeading,
  titleDisplay = "large",
  size,
  fullHeight = false,
  children,
}: SheetProps) {
  const isDesktop = useIsDesktop();

  return (
    <Drawer side={isDesktop ? "right" : "bottom"} open={open} onOpenChange={onOpenChange}>
      <DrawerPopup
        size={fullHeight && !isDesktop ? "large" : size}
        // Clear of the home indicator on a phone; a side drawer has none to clear.
        className={
          isDesktop
            ? "[--drawer-padding-bottom:1.5rem]"
            : "[--drawer-padding-bottom:calc(var(--safe-bottom)+2rem)]"
        }
        header={titleDisplay === "large" && <LargeTitle title={title} accessory={titleAccessory} />}
        bar={{ title, titleDisplay, leading: titleLeading }}
      >
        {children}
      </DrawerPopup>
    </Drawer>
  );
}

function LargeTitle({ title, accessory }: { title: ReactNode; accessory: ReactNode }) {
  if (!accessory) return <DrawerTitle>{title}</DrawerTitle>;
  return (
    <div className="flex items-center gap-3">
      <DrawerTitle className="pe-0">{title}</DrawerTitle>
      <div className="ms-auto">{accessory}</div>
    </div>
  );
}

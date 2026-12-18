import type { ReactNode } from "react";

import { Drawer, DrawerPopup, DrawerTitle } from "./drawer";
import type { DrawerSize, DrawerTitleDisplay } from "./drawer";
import { useIsDesktop } from "./use-is-desktop";

export interface SheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  titleAccessory?: ReactNode;
  titleLeading?: ReactNode;
  titleDisplay?: DrawerTitleDisplay;
  size?: DrawerSize;
  fullHeight?: boolean;
  children?: ReactNode;
}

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

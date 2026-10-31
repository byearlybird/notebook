import { Drawer as BaseDrawer } from "@base-ui/react/drawer";
import { XIcon } from "@phosphor-icons/react";
import { cva, cx } from "class-variance-authority";
import { createContext, use } from "react";

import { Button } from "./button";

type DrawerSide = "left" | "right" | "bottom";

// The side is chosen once, on the root, but the popup is what has to slide
// from it -- context carries it down so the two can't disagree.
const DrawerSideContext = createContext<DrawerSide>("right");

export interface DrawerProps extends Omit<BaseDrawer.Root.Props, "swipeDirection"> {
  /** The edge the drawer is attached to. It swipes back toward that edge to close. */
  side?: DrawerSide;
}

export function Drawer({ side = "right", ...props }: DrawerProps) {
  return (
    <DrawerSideContext value={side}>
      <BaseDrawer.Root {...props} swipeDirection={side === "bottom" ? "down" : side} />
    </DrawerSideContext>
  );
}

// Unstyled, as with `DialogTrigger`: `<DrawerTrigger render={<Button />}>`.
export const DrawerTrigger = BaseDrawer.Trigger;
export const DrawerClose = BaseDrawer.Close;

const drawerViewportVariants = cva("pointer-events-none fixed inset-0 z-50 flex", {
  variants: {
    side: {
      left: "justify-start",
      right: "justify-end",
      bottom: "items-end",
    },
  },
});

// `--drawer-padding` is the side inset, narrower for a bottom sheet so its
// content lines up with the page's; a sticky row that bleeds to the edge
// inside a drawer pulls back by the same amount.
const drawerPopupVariants = cva(
  "pointer-events-auto relative flex flex-col overflow-y-auto overscroll-contain bg-vellum-opaque px-(--drawer-padding) py-8 text-text shadow-float outline-none transition-transform duration-150 ease-out data-swiping:transition-none data-swiping:select-none motion-reduce:transition-none",
  {
    variants: {
      side: {
        left: "[--drawer-padding:2rem] h-full w-[min(22.5rem,calc(100vw-2.5rem))] translate-x-[var(--drawer-swipe-movement-x,0px)] border-e border-vellum-edge data-ending-style:-translate-x-full data-starting-style:-translate-x-full",
        right:
          "[--drawer-padding:2rem] h-full w-[min(22.5rem,calc(100vw-2.5rem))] translate-x-[var(--drawer-swipe-movement-x,0px)] border-s border-vellum-edge data-ending-style:translate-x-full data-starting-style:translate-x-full",
        bottom:
          "[--drawer-padding:1rem] max-h-[85dvh] w-full translate-y-[var(--drawer-swipe-movement-y,0px)] rounded-t-content border-t border-vellum-edge data-ending-style:translate-y-full data-starting-style:translate-y-full",
      },
    },
  },
);

export interface DrawerPopupProps extends Omit<BaseDrawer.Popup.Props, "className"> {
  className?: string;
  /** Where the drawer is portalled to. Defaults to `document.body`. */
  container?: BaseDrawer.Portal.Props["container"];
}

/**
 * The sliding panel with its portal, backdrop, and viewport. The backdrop
 * fades with swipe progress, so dragging the drawer away reveals the page
 * underneath as it goes.
 */
export function DrawerPopup({ children, className, container, ...props }: DrawerPopupProps) {
  const side = use(DrawerSideContext);

  return (
    <BaseDrawer.Portal container={container}>
      <BaseDrawer.Backdrop className="fixed inset-0 z-50 bg-scrim/70 opacity-[calc(1-var(--drawer-swipe-progress,0))] transition-opacity duration-150 ease-out data-ending-style:opacity-0 data-starting-style:opacity-0 motion-reduce:transition-none" />
      <BaseDrawer.Viewport className={drawerViewportVariants({ side })}>
        <BaseDrawer.Popup {...props} className={drawerPopupVariants({ side, className })}>
          {side === "bottom" && (
            <span
              aria-hidden="true"
              className="absolute top-2 left-1/2 h-1 w-10 -translate-x-1/2 rounded-full bg-border-strong"
            />
          )}
          <BaseDrawer.Content className="flex flex-col gap-4">{children}</BaseDrawer.Content>
        </BaseDrawer.Popup>
      </BaseDrawer.Viewport>
    </BaseDrawer.Portal>
  );
}

export interface DrawerTitleProps extends Omit<BaseDrawer.Title.Props, "className"> {
  className?: string;
}

export function DrawerTitle({ className, ...props }: DrawerTitleProps) {
  return (
    <BaseDrawer.Title
      {...props}
      className={
        // The end padding keeps a long title clear of `DrawerCloseButton`.
        cx("pe-10 font-display text-heading text-text", className)
      }
    />
  );
}

export interface DrawerDescriptionProps extends Omit<BaseDrawer.Description.Props, "className"> {
  className?: string;
}

export function DrawerDescription({ className, ...props }: DrawerDescriptionProps) {
  return (
    <BaseDrawer.Description {...props} className={cx("text-body text-text-muted", className)} />
  );
}

export type DrawerCloseButtonProps = Omit<BaseDrawer.Close.Props, "className" | "render">;

/** The corner × that dismisses the drawer. */
export function DrawerCloseButton({ children, ...props }: DrawerCloseButtonProps) {
  return (
    <BaseDrawer.Close
      aria-label="Close"
      {...props}
      render={<Button className="absolute top-4 right-4" intent="ghost" size="icon-sm" />}
    >
      {children ?? <XIcon />}
    </BaseDrawer.Close>
  );
}

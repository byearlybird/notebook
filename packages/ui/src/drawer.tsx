import { XIcon } from "@phosphor-icons/react";
import { Drawer as BaseDrawer } from "@base-ui/react/drawer";
import { cva, cx } from "class-variance-authority";
import { createContext, use } from "react";
import type { ReactNode } from "react";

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

// A bottom sheet stays put when the software keyboard opens, and the keyboard
// covers its lower part. Base UI's `VirtualKeyboardProvider` instead pads the
// sheet's scrolling area and scrolls the focused field above the keyboard. The
// viewport could end at the keyboard's top (`--drawer-keyboard-inset`), but
// then the whole sheet jumped up as the keyboard opened.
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
//
// Motion follows Base UI's drawer demos. While swiping, Base UI moves the
// popup with an inline `transform` and `transition: none`, so the position
// must be written as `transform` too: the inline one then replaces it, where
// Tailwind's `translate-*` (the separate `translate` property) would add to it
// and move the panel twice as far as the finger. On release the close runs
// for `--drawer-swipe-strength` × 400ms, so a hard flick leaves quickly and a
// slow drag eases out. Dragging past fully open rubber-bands a little; the
// panel-coloured shadow offset toward the attached edge fills the gap that
// would otherwise open between the panel and the screen edge.
//
// A bottom sheet also eases its height when its content grows or shrinks.
// `height: auto` can't be transitioned (even `interpolate-size` only animates
// between `auto` and a length, not auto to auto), so `observeContentHeight`
// measures the height the sheet would take and sets it as a length. Until the
// first measurement the variable is unset and the height falls back to
// `auto`, so opening only slides.
const drawerPopupVariants = cva(
  "pointer-events-auto relative flex flex-col overflow-y-auto overscroll-contain bg-vellum-opaque px-(--drawer-padding) py-8 text-text outline-none transition-[transform,height] duration-450 ease-drawer will-change-transform data-ending-style:duration-[calc(var(--drawer-swipe-strength,1)*400ms)] data-swiping:select-none motion-reduce:transition-none",
  {
    variants: {
      side: {
        left: "[--drawer-padding:2rem] h-full [transform:translateX(var(--drawer-swipe-movement-x,0px))] border-e border-vellum-edge shadow-[-3rem_0_0_var(--color-vellum-opaque),var(--shadow-float)] data-ending-style:[transform:translateX(-100%)] data-starting-style:[transform:translateX(-100%)]",
        right:
          "[--drawer-padding:2rem] h-full [transform:translateX(var(--drawer-swipe-movement-x,0px))] border-s border-vellum-edge shadow-[3rem_0_0_var(--color-vellum-opaque),var(--shadow-float)] data-ending-style:[transform:translateX(100%)] data-starting-style:[transform:translateX(100%)]",
        bottom:
          "[--drawer-padding:1rem] w-full [transform:translateY(var(--drawer-swipe-movement-y,0px))] rounded-t-overlay border-t border-vellum-edge shadow-[0_3rem_0_var(--color-vellum-opaque),var(--shadow-float)] data-ending-style:[transform:translateY(100%)] data-starting-style:[transform:translateY(100%)]",
      },
      // How much of the screen it takes: a side drawer's width, a bottom sheet's height.
      size: {
        default: "",
        large: "",
      },
    },
    compoundVariants: [
      {
        side: ["left", "right"],
        size: "default",
        className: "w-[min(22.5rem,calc(100vw-2.5rem))]",
      },
      { side: ["left", "right"], size: "large", className: "w-[min(40rem,calc(100vw-2.5rem))]" },
      {
        side: "bottom",
        size: "default",
        className:
          "h-(--drawer-natural-height) max-h-[min(85dvh,calc(100%-var(--safe-top,0px)-0.5rem))]",
      },
      // As tall as the screen allows, short of the status bar, whatever it holds.
      // 100% is the drawer viewport, the screen.
      { side: "bottom", size: "large", className: "h-[calc(100%-var(--safe-top,0px)-0.5rem)]" },
    ],
    defaultVariants: { size: "default" },
  },
);

export type DrawerSize = "default" | "large";

export interface DrawerPopupProps extends Omit<BaseDrawer.Popup.Props, "className"> {
  className?: string;
  /** `large` for a page's worth of content: a wide side drawer, or a full-height bottom sheet. */
  size?: DrawerSize;
  /** Above the content, such as the title. A bottom sheet drags from here as well as from its handle. */
  header?: ReactNode;
}

/**
 * The sliding panel with its portal, backdrop, and viewport. The backdrop
 * fades with swipe progress, so dragging the drawer away reveals the page
 * underneath as it goes.
 */
export function DrawerPopup({
  children,
  className,
  size = "default",
  header,
  ...props
}: DrawerPopupProps) {
  const side = use(DrawerSideContext);
  // Only a default bottom sheet sizes itself to its content.
  const fitsContent = side === "bottom" && size === "default";

  return (
    <BaseDrawer.Portal>
      <BaseDrawer.Backdrop className="fixed inset-0 z-50 bg-scrim/70 opacity-[calc(1-var(--drawer-swipe-progress,0))] transition-opacity duration-450 ease-drawer data-swiping:duration-0 data-ending-style:opacity-0 data-ending-style:duration-[calc(var(--drawer-swipe-strength,1)*400ms)] data-starting-style:opacity-0 motion-reduce:transition-none" />
      <BaseDrawer.VirtualKeyboardProvider>
        <BaseDrawer.Viewport className={drawerViewportVariants({ side })}>
          <BaseDrawer.Popup {...props} className={drawerPopupVariants({ side, size, className })}>
            {side === "bottom" && (
              <span
                aria-hidden="true"
                className="absolute top-2 left-1/2 h-1 w-10 -translate-x-1/2 rounded-full bg-border-strong"
              />
            )}
            <BaseDrawer.Content
              ref={fitsContent ? observeContentHeight : undefined}
              // A sheet of fixed height lets its content fill it, so a caller can pin
              // actions to the bottom with `mt-auto`. One sized to its content can't:
              // the content would never shrink below the height it set.
              className={cx("flex flex-col gap-4", !fitsContent && "grow")}
            >
              {header}
              <div
                // A bottom sheet drags from its top (the handle's strip and the header),
                // not from its body, so dragging a slider or scrolling a list inside it
                // can't pull the sheet along. Base UI skips a swipe that starts under
                // this attribute.
                data-base-ui-swipe-ignore={side === "bottom" ? "" : undefined}
                className={cx("flex flex-col gap-4", !fitsContent && "grow")}
              >
                {children}
              </div>
            </BaseDrawer.Content>
          </BaseDrawer.Popup>
        </BaseDrawer.Viewport>
      </BaseDrawer.VirtualKeyboardProvider>
    </BaseDrawer.Portal>
  );
}

// Sets `--drawer-natural-height` on the popup, the content's parent: the
// height it would take at `height: auto`. The padding is read rather than
// assumed, since callers such as `Sheet` change it.
function observeContentHeight(content: HTMLDivElement) {
  const popup = content.parentElement;
  if (!popup) return;

  const observer = new ResizeObserver(([entry]) => {
    const contentHeightPx = entry?.borderBoxSize[0]?.blockSize;
    if (contentHeightPx === undefined) return;
    const style = getComputedStyle(popup);
    const edgesPx =
      Number.parseFloat(style.paddingTop) +
      Number.parseFloat(style.paddingBottom) +
      Number.parseFloat(style.borderTopWidth) +
      Number.parseFloat(style.borderBottomWidth);
    popup.style.setProperty("--drawer-natural-height", `${contentHeightPx + edgesPx}px`);
  });
  observer.observe(content);
  return () => observer.disconnect();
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
        cx("pe-10 text-heading text-text", className)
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

export type DrawerCloseButtonProps = Omit<
  BaseDrawer.Close.Props,
  "children" | "className" | "render"
>;

/** The corner × that dismisses the drawer. */
export function DrawerCloseButton(props: DrawerCloseButtonProps) {
  return (
    <BaseDrawer.Close
      aria-label="Close"
      {...props}
      render={<Button className="absolute top-4 right-4" intent="ghost" size="icon-sm" />}
    >
      <XIcon />
    </BaseDrawer.Close>
  );
}

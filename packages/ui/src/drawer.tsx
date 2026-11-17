import { XIcon } from "@phosphor-icons/react";
import { Drawer as BaseDrawer } from "@base-ui/react/drawer";
import { cva, cx } from "class-variance-authority";
import { createContext, use, useCallback, useLayoutEffect, useMemo, useRef } from "react";
import type { ReactNode, RefObject } from "react";

import { Button } from "./button";

type DrawerSide = "left" | "right" | "bottom";

// The side is chosen once, on the root, but the popup is what has to slide
// from it -- context carries it down so the two can't disagree. The actions
// let a bottom sheet close the drawer once it has been scrolled away.
interface DrawerContextValue {
  side: DrawerSide;
  actionsRef: RefObject<BaseDrawer.Root.Actions | null>;
}

const DrawerContext = createContext<DrawerContextValue | null>(null);

function useDrawerContext(): DrawerContextValue {
  const context = use(DrawerContext);
  if (!context) throw new Error("DrawerPopup must be rendered inside a Drawer");
  return context;
}

export interface DrawerProps extends Omit<BaseDrawer.Root.Props, "swipeDirection" | "actionsRef"> {
  /** The edge the drawer is attached to. It swipes back toward that edge to close. */
  side?: DrawerSide;
}

export function Drawer({ side = "right", ...props }: DrawerProps) {
  const actionsRef = useRef<BaseDrawer.Root.Actions>(null);
  const context = useMemo(() => ({ side, actionsRef }), [side]);

  return (
    <DrawerContext value={context}>
      <BaseDrawer.Root
        {...props}
        actionsRef={actionsRef}
        swipeDirection={side === "bottom" ? "down" : side}
      />
    </DrawerContext>
  );
}

// Unstyled, as with `DialogTrigger`: `<DrawerTrigger render={<Button />}>`.
export const DrawerTrigger = BaseDrawer.Trigger;

// A bottom sheet stays put when the software keyboard opens; its scrolling
// area ends at the keyboard's top instead, so a `DrawerFooter` sits on the
// keyboard and the content scrolls under it. Base UI's `VirtualKeyboardProvider`
// measures the keyboard (`--drawer-keyboard-inset`) and scrolls the focused
// field into view. Moving the viewport up to the keyboard's top instead made
// the whole sheet jump as the keyboard opened.
//
// A bottom sheet's viewport is only as large as the sheet, inside the scroller
// that moves it. The provider looks for something to scroll from the focused
// field up to the viewport, and must not find that scroller.
const drawerViewportVariants = cva("", {
  variants: {
    side: {
      left: "pointer-events-none fixed inset-0 z-50 flex justify-start",
      right: "pointer-events-none fixed inset-0 z-50 flex justify-end",
      bottom: "",
    },
  },
});

// `--drawer-padding` is the side inset, a phone page's, kept on a side drawer
// too, where a wider one crowds a narrow panel; a sticky row that bleeds to
// the edge inside a drawer pulls back by the same amount.
// `--drawer-padding-bottom` (2rem unless a caller such as `Sheet` sets it) is the space below the
// content, inside the scrolling area so content scrolls to the screen's edge
// rather than being cut off above it. A `DrawerFooter` reaches over it. It is
// the content's padding, not the scrolling area's: WebKit keeps a sticky
// `DrawerFooter` inside its scroller's padding, which would lift it by as much.
//
// A side drawer's motion follows Base UI's drawer demos. While swiping, Base
// UI moves the popup with an inline `transform` and `transition: none`, so the
// position must be written as `transform` too: the inline one then replaces
// it, where Tailwind's `translate-*` (the separate `translate` property) would
// add to it and move the panel twice as far as the finger. On release the
// close runs for `--drawer-swipe-strength` × 400ms, so a hard flick leaves
// quickly and a slow drag eases out. Dragging past fully open rubber-bands a
// little; the panel-coloured shadow offset toward the attached edge fills the
// gap that would otherwise open between the panel and the screen edge.
//
// A bottom sheet is moved by its scroller instead (`BottomSheetScroller`),
// slides included: a transform on the popup would lengthen the scroll. Base UI
// waits only for the popup's own animations before it unmounts it, so while
// the scroller slides away the popup runs a transition of the same length
// (both `duration-450`) that changes nothing to the eye. A sheet dragged off
// the screen has no slide left to show, and `data-closed-by` drops the wait.
// https://github.com/mui/base-ui/blob/v1.7.0/packages/react/src/internals/useAnimationsFinished.ts
//
// A bottom sheet also eases its height when its content grows or shrinks.
// `height: auto` can't be transitioned (even `interpolate-size` only animates
// between `auto` and a length, not auto to auto), so `observeContentHeight`
// measures the height the sheet would take and sets it as a length. Until the
// first measurement the variable is unset and the height falls back to
// `auto`, so opening only slides.
const drawerPopupVariants = cva(
  "relative flex flex-col overflow-hidden bg-vellum-opaque [--drawer-padding:1rem] text-text [timeline-scope:--drawer-content-scroll] outline-none duration-450 ease-drawer motion-reduce:transition-none",
  {
    variants: {
      side: {
        left: "[transform:translateX(var(--drawer-swipe-movement-x,0px))] border-e border-vellum-edge shadow-[-3rem_0_0_var(--color-vellum-opaque),var(--shadow-float)] data-ending-style:[transform:translateX(-100%)] data-starting-style:[transform:translateX(-100%)]",
        right:
          "[transform:translateX(var(--drawer-swipe-movement-x,0px))] border-s border-vellum-edge shadow-[3rem_0_0_var(--color-vellum-opaque),var(--shadow-float)] data-ending-style:[transform:translateX(100%)] data-starting-style:[transform:translateX(100%)]",
        bottom:
          "w-full snap-end pt-(--drawer-bar-top) [--drawer-bar-top:1.5rem] [--drawer-content-top:0.5rem] rounded-t-overlay border-t border-vellum-edge shadow-float transition-[height,opacity] data-ending-style:opacity-[0.999] data-[closed-by=swipe]:duration-0",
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
        className:
          "pointer-events-auto h-full transition-transform will-change-transform [--drawer-bar-top:0.75rem] [--drawer-content-top:2rem] data-ending-style:duration-[calc(var(--drawer-swipe-strength,1)*400ms)] data-swiping:select-none",
      },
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
          "h-(--drawer-natural-height) max-h-[min(85dvh,calc(100dvh-var(--safe-top,0px)-0.5rem))]",
      },
      // As tall as the screen allows, short of the status bar, whatever it holds.
      { side: "bottom", size: "large", className: "h-[calc(100dvh-var(--safe-top,0px)-0.5rem)]" },
    ],
    defaultVariants: { size: "default" },
  },
);

export type DrawerSize = "default" | "large";

export interface DrawerPopupProps extends Omit<BaseDrawer.Popup.Props, "className"> {
  className?: string;
  /** `large` for a page's worth of content: a wide side drawer, or a full-height bottom sheet. */
  size?: DrawerSize;
  /** Above the content, such as the title. */
  header?: ReactNode;
  /** A bar across the top, holding the title and a control that stays put. */
  bar?: DrawerBarProps;
}

/**
 * Where the bar's title sits. `large`: in the `header`, which names the drawer,
 * and echoed in the bar once it has scrolled away. `inline`: in the bar from
 * the start, as on a screen opened from another, and without a `header` title.
 */
export type DrawerTitleDisplay = "large" | "inline";

interface DrawerBarProps {
  title: ReactNode;
  titleDisplay: DrawerTitleDisplay;
  /** Pinned at the bar's start, such as a back button. */
  leading?: ReactNode;
}

/**
 * As on a page, a bar echoes a large title once it has scrolled under it, or
 * holds an inline one, and it holds a control that stays put while the
 * content scrolls. Its vellum and bottom edge appear once there is content
 * under them; outside the scrolling area, it follows that area's scroll by
 * name. Only its controls catch taps; the rest of it passes them to what's
 * under it, such as a header's title accessory. `--drawer-bar-top` places its row, below a bottom
 * sheet's handle, its controls as near the edges as a `DrawerCloseButton`.
 */
function DrawerBar({ title, titleDisplay, leading }: DrawerBarProps) {
  return (
    // Taps pass through to the header under it, such as a title accessory,
    // and only its controls catch them.
    <div className="pointer-events-none absolute inset-x-0 top-0 z-10 px-4 pt-(--drawer-bar-top) [--scroll-timeline:--drawer-content-scroll]">
      {/* Fades in with the title, without its rise. */}
      <div
        aria-hidden="true"
        className="absolute inset-0 vellum-flush border-b border-vellum-edge opacity-0 [animation-fill-mode:both] [animation-name:fade-in] [animation-range:1rem_3rem] [animation-timeline:var(--scroll-timeline)] [animation-timing-function:linear]"
      />
      {/* The sides share the width equally, so the title stays centred, and
          clear of a `DrawerCloseButton` on the end. */}
      <div className="relative flex h-10 items-center gap-2">
        <div className="flex min-w-8 flex-1 justify-start *:pointer-events-auto">{leading}</div>
        {titleDisplay === "inline" ? (
          <BaseDrawer.Title className="truncate text-subhead text-text">{title}</BaseDrawer.Title>
        ) : (
          // The header's title names the drawer for assistive tech; this is its echo.
          <p aria-hidden="true" className="truncate text-subhead appear-on-scroll">
            {title}
          </p>
        )}
        <div className="min-w-8 flex-1" />
      </div>
    </div>
  );
}

/**
 * The sliding panel with its portal, backdrop, and viewport. The backdrop
 * fades with the drag, so dragging the drawer away reveals the page underneath
 * as it goes.
 */
export function DrawerPopup({
  children,
  className,
  size = "default",
  header,
  bar,
  ...props
}: DrawerPopupProps) {
  const { side } = useDrawerContext();
  const barHasRow = bar !== undefined && (bar.leading != null || bar.titleDisplay === "inline");
  // Only a default bottom sheet sizes itself to its content.
  const fitsContent = side === "bottom" && size === "default";

  const backdrop = (
    <BaseDrawer.Backdrop className="fixed inset-0 z-50 bg-scrim/70 opacity-[calc(1-var(--drawer-swipe-progress,0))] transition-opacity duration-450 ease-drawer data-swiping:duration-0 data-ending-style:opacity-0 data-ending-style:duration-[calc(var(--drawer-swipe-strength,1)*400ms)] data-starting-style:opacity-0 motion-reduce:transition-none" />
  );
  const popup = (
    <BaseDrawer.Popup {...props} className={drawerPopupVariants({ side, size, className })}>
      {bar && <DrawerBar {...bar} />}
      {/* In the popup's top padding, outside the scrolling area: content
          scrolls under the padding's edge rather than under the handle, and a
          drag from here moves the sheet however far the content is scrolled. */}
      {side === "bottom" && (
        <span
          aria-hidden="true"
          className="absolute top-2 left-1/2 z-10 h-1 w-10 -translate-x-1/2 rounded-full bg-border-strong"
        />
      )}
      <div
        className={cx(
          "flex min-h-0 grow flex-col overflow-y-auto px-(--drawer-padding) [scroll-timeline:--drawer-content-scroll_block]",
          // Clear of the bar's row (`h-10`) when it holds something, as it stays over the top of the content.
          barHasRow ? "pt-[calc(var(--drawer-content-top)+2.5rem)]" : "pt-(--drawer-content-top)",
          // Not on a bottom sheet, where a drag down from the top carries on into the sheet.
          side !== "bottom" && "overscroll-contain",
        )}
      >
        <BaseDrawer.Content
          ref={fitsContent ? observeContentHeight : undefined}
          // A sheet of fixed height lets its content fill it, so a `DrawerFooter`
          // pins to the bottom. One sized to its content can't: the content would
          // never shrink below the height it set.
          className={cx(
            "flex flex-col gap-4 pb-(--drawer-padding-bottom,2rem)",
            !fitsContent && "grow",
          )}
        >
          {header}
          <div className={cx("flex flex-col gap-4", !fitsContent && "grow")}>{children}</div>
        </BaseDrawer.Content>
      </div>
      {/* With the keyboard up, this lifts the scrolling area's end so a
          `DrawerFooter`'s actions sit 1rem above the keyboard. Left out of the
          measured height, so a sheet sized to its content doesn't grow as the
          keyboard opens. */}
      <div
        aria-hidden="true"
        className="h-[max(0px,calc(var(--drawer-keyboard-inset,0px)-var(--drawer-padding-bottom,2rem)+1rem))] shrink-0"
      />
    </BaseDrawer.Popup>
  );

  if (side !== "bottom") {
    return (
      <BaseDrawer.Portal>
        {backdrop}
        <BaseDrawer.VirtualKeyboardProvider>
          <BaseDrawer.Viewport className={drawerViewportVariants({ side })}>
            {popup}
          </BaseDrawer.Viewport>
        </BaseDrawer.VirtualKeyboardProvider>
      </BaseDrawer.Portal>
    );
  }

  return (
    <BaseDrawer.Portal>
      {/* `timeline-scope` lets the scrim, outside the sheet's scroller, follow its scroll.
          `--drawer-overshoot` is how far past the screen's edge the closed snap point
          leaves the sheet: the slow end of the snap then runs out of sight, and the
          sheet closes as soon as it has left the screen rather than once it has
          come to rest. */}
      <div className="[timeline-scope:--drawer-scroll] [--drawer-overshoot:50px]">
        {/* Two layers of opacity: this one follows the scroll, and the backdrop
            inside fades for an open or a close that isn't a drag. Without
            scroll-driven animations the scrim stays dark until the sheet closes. */}
        <div className="fixed inset-0 z-50 [animation-name:fade-in] [animation-timeline:--drawer-scroll] [animation-timing-function:linear] [animation-fill-mode:both] [animation-range-start:var(--drawer-overshoot)] supports-[animation-timeline:scroll()]:opacity-0">
          {backdrop}
        </div>
        <BaseDrawer.VirtualKeyboardProvider>
          <BottomSheetScroller>
            <BaseDrawer.Viewport className={drawerViewportVariants({ side })}>
              {popup}
            </BaseDrawer.Viewport>
          </BottomSheetScroller>
        </BaseDrawer.VirtualKeyboardProvider>
      </div>
    </BaseDrawer.Portal>
  );
}

// A bottom sheet is dragged by scrolling rather than by script: it sits at the
// end of a scroller that snaps to two places, the sheet fully shown and the
// sheet scrolled out below the screen. The browser moves it, with its own
// momentum and off the main thread, where Base UI's swipe ran script at every
// touch move and dragged less smoothly than a native sheet. Reflect's
// open-source app moves its drawers the same way:
// https://github.com/team-reflect/reflect-open (apps/web/src/mobile/scroll-drawer.tsx).
//
// It is its own component so that it mounts with the portal: the scroller is
// set up once, as it appears, and not again when the content re-renders.
function BottomSheetScroller({ children }: { children: ReactNode }) {
  const { actionsRef } = useDrawerContext();
  const scrollerRef = useRef<HTMLDivElement>(null);
  const close = useCallback(() => actionsRef.current?.close(), [actionsRef]);
  useLayoutEffect(() => {
    if (!scrollerRef.current) return;
    return setUpBottomSheetScroller(scrollerRef.current, close);
  }, [close]);

  return (
    <div
      ref={scrollerRef}
      // Base UI's own swipe leaves alone a touch that starts under this attribute.
      data-base-ui-swipe-ignore=""
      // Only a finger drags the sheet: a wheel that reached the top of a list
      // inside it would otherwise carry on and scroll the sheet away. While it
      // closes, the scroller must not take touches meant for the page. The
      // opening slide is an animation rather than a transition from
      // `data-starting-style`: pinning the scroll as it mounts computes the
      // scroller's style before Base UI sets that attribute, so a transition
      // from it would start from the open position.
      className="fixed inset-0 z-50 animate-[drawer-slide-up_450ms_var(--ease-drawer)] snap-y snap-mandatory overflow-hidden overscroll-none transition-[translate] duration-450 ease-drawer [scroll-timeline:--drawer-scroll_block] [scrollbar-width:none] has-data-ending-style:pointer-events-none has-data-ending-style:translate-y-(--drawer-sheet-height) motion-reduce:animate-none motion-reduce:transition-none pointer-coarse:overflow-y-auto"
    >
      {/* The page shows through these two, and a tap on it closes the drawer: to
          Base UI they are inside it, not the outside it closes on. The overshoot
          is its own snap area: one taller than the scroller could come to rest
          anywhere along it, with the sheet's edge still at the screen's. */}
      <div className="h-(--drawer-overshoot) snap-start" onClick={close} />
      <div className="h-full" onClick={close} />
      {children}
    </div>
  );
}

// Starts the scroller at the open snap point before the first paint, keeps it
// there as the sheet resizes, and closes the drawer once the sheet has been
// scrolled off the screen.
function setUpBottomSheetScroller(scroller: HTMLDivElement, close: () => void) {
  const popup = scroller.querySelector<HTMLElement>("[role=dialog]");
  if (!popup) return;

  // `--drawer-sheet-height` is how far the opening and closing slides travel:
  // the sheet's own height, so a short sheet doesn't spend most of the slide
  // off the screen. Content that grows, or a rotation, moves the open snap
  // point; the scroll is pinned to it here, as Reflect's is, rather than left
  // to the browser to snap again.
  const pinOpen = () => {
    scroller.style.setProperty("--drawer-sheet-height", `${popup.offsetHeight}px`);
    scroller.scrollTop = scroller.scrollHeight;
  };
  pinOpen();
  const resizeObserver = new ResizeObserver(pinOpen);
  resizeObserver.observe(popup);
  resizeObserver.observe(scroller);

  // The opening slide moves the scroller and the popup together, so it doesn't
  // read as the popup having left.
  const intersectionObserver = new IntersectionObserver(
    ([entry]) => {
      if (!entry || entry.isIntersecting) return;
      popup.setAttribute("data-closed-by", "swipe");
      close();
    },
    { root: scroller },
  );
  intersectionObserver.observe(popup);

  return () => {
    resizeObserver.disconnect();
    intersectionObserver.disconnect();
  };
}

// Sets `--drawer-natural-height` on the popup: the height it would take at
// `height: auto`: the content's, bottom padding included, with the space above
// it and the popup's border. The space above is read rather than assumed,
// since it depends on the side and on the bar.
function observeContentHeight(content: HTMLDivElement) {
  const scroller = content.parentElement;
  const popup = scroller?.parentElement;
  if (!scroller || !popup) return;

  const observer = new ResizeObserver(([entry]) => {
    const contentHeightPx = entry?.borderBoxSize[0]?.blockSize;
    if (contentHeightPx === undefined) return;
    const scrollerStyle = getComputedStyle(scroller);
    const popupStyle = getComputedStyle(popup);
    const edgesPx =
      Number.parseFloat(scrollerStyle.paddingTop) +
      Number.parseFloat(popupStyle.paddingTop) +
      Number.parseFloat(popupStyle.borderTopWidth) +
      Number.parseFloat(popupStyle.borderBottomWidth);
    popup.style.setProperty("--drawer-natural-height", `${contentHeightPx + edgesPx}px`);
  });
  observer.observe(content);
  return () => observer.disconnect();
}

/**
 * A drawer's actions, such as a form's Save: at the foot of a full-height
 * drawer, and above the keyboard while it's up. Content that scrolls under it
 * shows through vellum. It must come last, in the drawer or in a form that
 * fills it (`grow`), as it sticks within its parent.
 */
export function DrawerFooter({ children }: { children: ReactNode }) {
  return (
    // Bleeds to the drawer's edges and over the content's bottom padding, its
    // own padding pulled back by the margins so its buttons stay in place.
    <div className="sticky bottom-0 -mx-(--drawer-padding) mt-auto -mb-(--drawer-padding-bottom,2rem) flex flex-col gap-2 px-(--drawer-padding) pt-3 pb-(--drawer-padding-bottom,2rem) vellum-until-end">
      {children}
    </div>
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
      // In line with the bar's row, and above the bar, which it would otherwise sit under once scrolled.
      render={
        <Button
          className="absolute top-[calc(var(--drawer-bar-top)+0.25rem)] right-4 z-20"
          intent="ghost"
          size="icon-sm"
        />
      }
    >
      <XIcon />
    </BaseDrawer.Close>
  );
}

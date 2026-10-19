import { ScrollArea as BaseScrollArea } from "@base-ui/react/scroll-area";
import { cx } from "class-variance-authority";

export interface ScrollAreaProps extends Omit<BaseScrollArea.Root.Props, "className"> {
  className?: string;
}

/**
 * A scrolling region with the same overlay scrollbar in every browser, in
 * place of the native one that Chrome draws as a gutter and Safari as an
 * overlay. The bar is hidden until the content scrolls and fades out again
 * once it stops, as on macOS; hovering the bar's edge brings it back so it can
 * be grabbed as it goes.
 *
 * Size the `ScrollArea` (it is the box), and put the content inside a
 * `ScrollAreaViewport`, which is the element that scrolls.
 */
export function ScrollArea({ children, className, ...props }: ScrollAreaProps) {
  return (
    <BaseScrollArea.Root {...props} className={cx("min-h-0", className)}>
      {children}
      <BaseScrollArea.Scrollbar className="group/scrollbar flex w-3 justify-center py-0.5 opacity-0 transition-opacity delay-700 duration-250 ease-out hover:bg-surface-hover/60 hover:opacity-100 hover:delay-0 hover:duration-75 data-scrolling:opacity-100 data-scrolling:delay-0 data-scrolling:duration-75 motion-reduce:transition-none">
        <BaseScrollArea.Thumb className="w-1.5 rounded-full bg-text-muted/50 transition-[width,background-color] duration-150 group-hover/scrollbar:w-2 group-hover/scrollbar:bg-text-muted/70 motion-reduce:transition-none" />
      </BaseScrollArea.Scrollbar>
    </BaseScrollArea.Root>
  );
}

export interface ScrollAreaViewportProps extends Omit<BaseScrollArea.Viewport.Props, "className"> {
  className?: string;
}

/**
 * The element that scrolls: `scrollTop`, `onScroll`, and sticky children all
 * belong to it. It fills the `ScrollArea`, so the content can be its children
 * directly.
 */
export function ScrollAreaViewport({ className, ...props }: ScrollAreaViewportProps) {
  return (
    <BaseScrollArea.Viewport
      {...props}
      className={cx(
        "h-full outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus-ring",
        className,
      )}
    />
  );
}

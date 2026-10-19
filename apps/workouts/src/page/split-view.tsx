import { cva } from "class-variance-authority";
import type { ReactNode } from "react";

const listColumnVariants = cva(
  // min-w-0, or a line that never wraps, such as a truncated title, widens the list past the screen
  "h-full min-w-0 flex-1 lg:w-96 lg:flex-none lg:shrink-0 lg:border-r lg:border-border",
  { variants: { detailOpen: { true: "max-lg:hidden", false: "" } } },
);

const detailColumnVariants = cva("h-full min-w-0 flex-1", {
  variants: { detailOpen: { true: "", false: "max-lg:hidden" } },
});

type Props = {
  /** Names the list's landmark, e.g. "Timeline" */
  listLabel: string;
  list: ReactNode;
  /** Whether a route below the list is open, e.g. a workout under Home */
  detailOpen: boolean;
  /** The open item, or what to show beside the list when nothing is */
  children: ReactNode;
};

/**
 * A section's list and whatever is open from it. The structure is the same at
 * every width, so resizing never remounts either side: on desktop they sit side
 * by side, on phones whichever the route is on fills the screen.
 */
export function SplitView({ listLabel, list, detailOpen, children }: Props) {
  return (
    <div className="flex h-full">
      <section aria-label={listLabel} className={listColumnVariants({ detailOpen })}>
        {list}
      </section>
      <div className={detailColumnVariants({ detailOpen })}>{children}</div>
    </div>
  );
}

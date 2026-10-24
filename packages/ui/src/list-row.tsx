import { useRender } from "@base-ui/react/use-render";
import { cva } from "class-variance-authority";
import type { VariantProps } from "class-variance-authority";
import type { ReactNode } from "react";

const listRowVariants = cva(
  "-mx-2 flex items-center gap-4 rounded-content px-2 transition-colors duration-150 outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring motion-reduce:transition-none",
  {
    variants: {
      // Pressed and current rows take the next surface up, so they show on either ground
      ground: {
        bg: "active:bg-surface aria-current:bg-surface",
        surface: "active:bg-surface-hover aria-current:bg-surface-hover",
      },
    },
    defaultVariants: { ground: "bg" },
  },
);

export interface ListRowProps
  extends
    Omit<useRender.ComponentProps<"a">, "className" | "children" | "title">,
    VariantProps<typeof listRowVariants> {
  title: ReactNode;
  /** A short line under the title, such as tags or a count */
  meta?: ReactNode;
  /** Muted text under that, clipped to `detailLines` */
  detail?: ReactNode;
  detailLines?: 1 | 2;
  /** Leads the row, outside the divider: a photo or an icon */
  leading?: ReactNode;
}

/**
 * One item in a list that opens it: an optional photo or icon beside a title,
 * a meta line and a muted detail. Rows are divided by a rule under the text,
 * not a card around each. It renders an anchor; hand a router's link to
 * `render` (`render={<Link to="/recipes/$recipeId" … />}`). It darkens while
 * pressed and stays highlighted while its link is the current page
 * (`aria-current="page"`, which router links set). In a sheet, whose ground is
 * `surface`, set `ground="surface"` so those states still show.
 */
export function ListRow({
  title,
  meta,
  detail,
  detailLines = 1,
  leading,
  ground,
  ref,
  render,
  ...props
}: ListRowProps) {
  return useRender({
    defaultTagName: "a",
    ref,
    render,
    props: {
      ...props,
      className: listRowVariants({ ground }),
      children: (
        <>
          {leading !== undefined && <span className="shrink-0">{leading}</span>}
          <span className="flex min-w-0 flex-1 flex-col gap-1 border-b border-border py-3">
            <span className="line-clamp-2 font-display text-heading text-text">{title}</span>
            {meta !== undefined && <span className="min-w-0 text-label text-text">{meta}</span>}
            {detail !== undefined && (
              // Clipped by CSS rather than cut in code, so it fills its lines at any width
              <span
                className={
                  detailLines === 1 ? "truncate text-text-muted" : "line-clamp-2 text-text-muted"
                }
              >
                {detail}
              </span>
            )}
          </span>
        </>
      ),
    },
  });
}

import { useRender } from "@base-ui/react/use-render";
import { cva, cx } from "class-variance-authority";
import type { VariantProps } from "class-variance-authority";
import type { ReactNode } from "react";

const listRowVariants = cva(
  "-mx-2 flex items-center gap-4 rounded-detail px-2 transition-colors duration-150 outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring motion-reduce:transition-none",
  {
    variants: {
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
  meta?: ReactNode;
  detail?: ReactNode;
  detailLines?: 1 | 2;
  leading?: ReactNode;
}

/**
 * In a sheet, whose ground is `surface`, set `ground="surface"` so the pressed and current states
 * still show.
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
            <span className="line-clamp-2 text-body font-medium text-text">{title}</span>
            {meta !== undefined && <span className="min-w-0 text-label text-text">{meta}</span>}
            {detail !== undefined && (
              <span
                className={cx("text-text-muted", detailLines === 1 ? "truncate" : "line-clamp-2")}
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

import { cx } from "class-variance-authority";
import type { ComponentProps, ReactNode } from "react";

// A table's rows are grids on the same columns, which each table passes, with the rows' height, as `className`.
// Every row bleeds into the gutter as `ListRow` does, so a highlight has room and the columns still line up.

/** The row naming a table's columns. */
export function TableHead({ className, children }: { className: string; children: ReactNode }) {
  return (
    <div
      className={cx(
        className,
        "-mx-2 border-b border-border px-2 py-1 text-micro text-text-muted uppercase",
      )}
    >
      {children}
    </div>
  );
}

/**
 * A row that opens something in place, such as a sheet. It highlights while
 * pressed and, on desktop, under the pointer. A row that opens a page is a
 * router link with the same classes.
 */
export function TableRow({ className, ...props }: ComponentProps<"button">) {
  return (
    <button
      type="button"
      {...props}
      className={cx(
        className,
        "-mx-2 rounded-content border-b border-border px-2 text-start outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring active:bg-surface lg:hover:bg-surface",
      )}
    />
  );
}

import { cva } from "class-variance-authority";

// Menu, Select and Combobox float the same panel of the same options, so the
// two definitions are shared here rather than restated per component.

/** The floating panel: anchored, at least as wide as its trigger, scaling in from its anchor. */
export const popupVariants = cva(
  "max-h-(--available-height) min-w-[max(var(--anchor-width),11.25rem)] origin-(--transform-origin) overflow-y-auto rounded-content border border-vellum-edge vellum p-1 text-text shadow-float outline-none transition-[opacity,scale] duration-150 ease-out data-ending-style:scale-97 data-ending-style:opacity-0 data-starting-style:scale-97 data-starting-style:opacity-0 motion-reduce:transition-none",
);

/** One row inside a popup. Highlight follows the keyboard as well as the pointer. */
export const optionVariants = cva(
  "flex min-h-9 cursor-default items-center gap-3 rounded-content px-3 text-control outline-none select-none data-disabled:text-text-disabled [&>svg]:size-4",
  {
    variants: {
      intent: {
        default: "text-text data-highlighted:bg-surface-hover",
        danger: "text-danger data-highlighted:bg-danger data-highlighted:text-on-fill",
      },
    },
    defaultVariants: {
      intent: "default",
    },
  },
);

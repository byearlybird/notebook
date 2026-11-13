import { Radio as BaseRadio } from "@base-ui/react/radio";
import { RadioGroup as BaseRadioGroup } from "@base-ui/react/radio-group";
import { cva, cx } from "class-variance-authority";
import { createContext, use } from "react";
import { SelectorFillMark } from "./selector-fill-mark";
import { useFillDrag } from "./use-fill-drag";
import { useSelectorFill } from "./use-selector-fill";

type Intent = "primary" | "secondary";
type Size = "md" | "sm";

// The fill behind the segments is the group's, so the group owns the intent
// and size, and its segments read them to colour and size themselves.
const GroupContext = createContext<{ intent: Intent; size: Size }>({
  intent: "primary",
  size: "md",
});

const ITEM_SLOT = "segmented-control-item";

export interface SegmentedControlProps extends Omit<BaseRadioGroup.Props, "className"> {
  /** `secondary` is for a quiet switch beside the content rather than a choice in a form. */
  intent?: Intent;
  /** `sm` fits a toolbar beside other controls. */
  size?: Size;
  className?: string;
}

/**
 * A pill of mutually exclusive options -- a view switch or a filter. It is a
 * radio group underneath, so exactly one segment is chosen and the arrow keys
 * move between them. Give it an `aria-label`.
 *
 * Like `TabBar`, one fill sits behind the segments and springs to the chosen
 * one, and a press can pick it up and slide it to another.
 */
export function SegmentedControl({
  intent = "primary",
  size = "md",
  className,
  ref,
  children,
  ...props
}: SegmentedControlProps) {
  const { containerRef, fillRef, ...fill } = useSelectorFill(
    `[data-slot="${ITEM_SLOT}"][data-checked]`,
  );
  const dragHandlers = useFillDrag(fill, {
    itemSlot: ITEM_SLOT,
    isCurrent: (item) => item.hasAttribute("data-checked"),
  });

  return (
    <GroupContext value={{ intent, size }}>
      <BaseRadioGroup
        {...props}
        {...dragHandlers}
        ref={(node: HTMLDivElement | null) => {
          containerRef.current = node;
          if (typeof ref === "function") return ref(node);
          if (ref) ref.current = node;
        }}
        className={cx(
          // Vertical pans still scroll the page; a sideways drag slides the fill.
          "relative inline-flex touch-pan-y rounded-control border border-border bg-surface",
          size === "sm" ? "gap-0.5 p-0.5" : "gap-1 p-1",
          className,
        )}
      >
        <SelectorFillMark
          ref={fillRef}
          tone={intent === "primary" ? "action" : "quiet"}
          className="transition-[scale] duration-150 ease-out motion-safe:in-data-held:scale-105"
        />
        {children}
      </BaseRadioGroup>
    </GroupContext>
  );
}

const segmentedControlItemVariants = cva(
  "relative inline-flex items-center justify-center gap-2 rounded-control text-label font-medium whitespace-nowrap text-text-muted transition-colors duration-150 outline-none select-none not-in-data-held:hover:not-data-checked:not-data-disabled:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring data-disabled:cursor-not-allowed data-disabled:text-text-disabled motion-reduce:transition-none [&>svg]:size-4",
  {
    variants: {
      // While the fill is held, the segment under it (`data-targeted`) takes
      // the chosen segment's colour instead.
      intent: {
        primary: "not-in-data-held:data-checked:text-on-fill data-targeted:text-on-fill",
        secondary: "not-in-data-held:data-checked:text-text data-targeted:text-text",
      },
      size: {
        md: "h-8 px-4",
        sm: "h-7 px-3",
      },
    },
  },
);

export interface SegmentedControlItemProps extends Omit<BaseRadio.Root.Props, "className"> {
  className?: string;
}

/** One segment. An icon-only segment needs an `aria-label`. */
export function SegmentedControlItem({ className, ...props }: SegmentedControlItemProps) {
  const { intent, size } = use(GroupContext);
  return (
    <BaseRadio.Root
      {...props}
      data-slot={ITEM_SLOT}
      className={segmentedControlItemVariants({ intent, size, className })}
    />
  );
}

import { Radio as BaseRadio } from "@base-ui/react/radio";
import { RadioGroup as BaseRadioGroup } from "@base-ui/react/radio-group";
import { cx } from "class-variance-authority";

export interface SegmentedControlProps extends Omit<BaseRadioGroup.Props, "className"> {
  className?: string;
}

/**
 * A pill of mutually exclusive options -- a view switch or a filter. It is a
 * radio group underneath, so exactly one segment is chosen and the arrow keys
 * move between them. Give it an `aria-label`.
 */
export function SegmentedControl({ className, ...props }: SegmentedControlProps) {
  return (
    <BaseRadioGroup
      {...props}
      className={cx(
        "inline-flex gap-1 rounded-control border border-border bg-surface p-1",
        className,
      )}
    />
  );
}

export interface SegmentedControlItemProps extends Omit<BaseRadio.Root.Props, "className"> {
  className?: string;
}

/** One segment. An icon-only segment needs an `aria-label`. */
export function SegmentedControlItem({ className, ...props }: SegmentedControlItemProps) {
  return (
    <BaseRadio.Root
      {...props}
      className={cx(
        "inline-flex h-8 items-center justify-center gap-2 rounded-control px-4 font-display text-label font-medium whitespace-nowrap text-text-muted transition-colors duration-150 outline-none select-none hover:not-data-checked:not-data-disabled:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring data-checked:bg-action data-checked:text-on-fill data-disabled:cursor-not-allowed data-disabled:text-text-disabled motion-reduce:transition-none [&>svg]:size-4",
        className,
      )}
    />
  );
}

import { Toggle as BaseToggle } from "@base-ui/react/toggle";
import { ToggleGroup as BaseToggleGroup } from "@base-ui/react/toggle-group";
import { cx } from "class-variance-authority";

export interface ToggleGroupProps<Value extends string> extends Omit<
  BaseToggleGroup.Props<Value>,
  "className"
> {
  className?: string;
}

/**
 * A row of icon buttons that share one pressed state -- lighter than a
 * `SegmentedControl`, for a toolbar where the choice sits among other
 * actions. One item is pressed at a time unless `multiple` is set; pressing
 * the pressed item again empties the value, so a group that must always hold
 * one should ignore an empty change. Give it an `aria-label`.
 */
export function ToggleGroup<Value extends string>({
  className,
  ...props
}: ToggleGroupProps<Value>) {
  return <BaseToggleGroup {...props} className={cx("inline-flex gap-1", className)} />;
}

export interface ToggleGroupItemProps<Value extends string> extends Omit<
  BaseToggle.Props<Value>,
  "className"
> {
  className?: string;
}

/** One button in a `ToggleGroup`. Its icon is its only content, so it needs an `aria-label`. */
export function ToggleGroupItem<Value extends string>({
  className,
  ...props
}: ToggleGroupItemProps<Value>) {
  return (
    <BaseToggle
      {...props}
      className={cx(
        "inline-flex size-10 shrink-0 items-center justify-center rounded-control text-text-muted transition-colors duration-150 outline-none select-none hover:not-data-pressed:not-data-disabled:bg-surface-hover hover:not-data-pressed:not-data-disabled:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring data-pressed:bg-action data-pressed:text-on-fill data-disabled:cursor-not-allowed data-disabled:text-text-disabled motion-reduce:transition-none [&>svg]:size-4",
        className,
      )}
    />
  );
}

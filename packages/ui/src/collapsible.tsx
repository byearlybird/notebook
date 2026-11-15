import { Collapsible as BaseCollapsible } from "@base-ui/react/collapsible";
import { CaretRightIcon } from "@phosphor-icons/react";
import { cx } from "class-variance-authority";

export const Collapsible = BaseCollapsible.Root;

export interface CollapsibleTriggerProps extends Omit<BaseCollapsible.Trigger.Props, "className"> {
  className?: string;
}

/**
 * A section's heading that shows and hides its panel, a caret after the label
 * turning down while open. It fills its row, so the whole row is the target. Sized as a caption, for a list's heading; it is a
 * button, so it carries no heading level of its own -- wrap it in one.
 */
export function CollapsibleTrigger({ className, children, ...props }: CollapsibleTriggerProps) {
  return (
    <BaseCollapsible.Trigger
      {...props}
      className={cx(
        "group flex w-full items-center gap-1.5 rounded-detail text-caption font-bold text-text-muted transition-colors duration-150 outline-none hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring motion-reduce:transition-none",
        className,
      )}
    >
      {children}
      <CaretRightIcon
        aria-hidden="true"
        weight="bold"
        className="size-3 transition-transform duration-150 group-data-panel-open:rotate-90 motion-reduce:transition-none"
      />
    </BaseCollapsible.Trigger>
  );
}

export interface CollapsiblePanelProps extends Omit<BaseCollapsible.Panel.Props, "className"> {
  className?: string;
}

/** The content a `CollapsibleTrigger` shows and hides, its height animating between. */
export function CollapsiblePanel({ className, ...props }: CollapsiblePanelProps) {
  return (
    <BaseCollapsible.Panel
      {...props}
      className={cx(
        "h-(--collapsible-panel-height) overflow-hidden transition-[height] duration-200 ease-out data-ending-style:h-0 data-starting-style:h-0 motion-reduce:transition-none",
        className,
      )}
    />
  );
}

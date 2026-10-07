import { Switch as BaseSwitch } from "@base-ui/react/switch";
import { cx } from "class-variance-authority";

export interface SwitchProps extends Omit<BaseSwitch.Root.Props, "className"> {
  className?: string;
}

/**
 * An on/off setting that applies immediately. The on state is the accent --
 * the one place it fills a control -- so a row of switches scans at a glance.
 */
export function Switch({ className, ...props }: SwitchProps) {
  return (
    <BaseSwitch.Root
      {...props}
      className={cx(
        "inline-flex h-6 w-10 shrink-0 items-center rounded-control border border-border-strong p-0.5 transition-colors duration-150 outline-none hover:not-data-disabled:not-data-checked:border-text-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring data-checked:border-accent data-checked:bg-accent data-disabled:cursor-not-allowed data-disabled:border-border data-disabled:bg-fill-disabled motion-reduce:transition-none",
        className,
      )}
    >
      <BaseSwitch.Thumb className="size-4.5 rounded-control bg-text transition-[translate,background-color] duration-150 data-checked:translate-x-4 data-checked:bg-on-fill data-disabled:bg-text-disabled motion-reduce:transition-none" />
    </BaseSwitch.Root>
  );
}

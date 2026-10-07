import { Radio as BaseRadio } from "@base-ui/react/radio";
import { RadioGroup as BaseRadioGroup } from "@base-ui/react/radio-group";
import { cx } from "class-variance-authority";

export interface RadioGroupProps extends Omit<BaseRadioGroup.Props, "className"> {
  className?: string;
}

/** Stacks its radios; selection and arrow-key movement are Base UI's. */
export function RadioGroup({ className, ...props }: RadioGroupProps) {
  return <BaseRadioGroup {...props} className={cx("flex flex-col gap-3", className)} />;
}

export interface RadioProps extends Omit<BaseRadio.Root.Props, "className"> {
  className?: string;
}

/** The circle alone; label it the way you would a `Checkbox`. */
export function Radio({ className, ...props }: RadioProps) {
  return (
    <BaseRadio.Root
      {...props}
      className={cx(
        "inline-flex size-5 shrink-0 items-center justify-center rounded-control border border-border-strong transition-colors duration-150 outline-none hover:not-data-disabled:not-data-checked:border-text-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring data-checked:border-action data-disabled:cursor-not-allowed data-disabled:border-border data-disabled:bg-fill-disabled motion-reduce:transition-none",
        className,
      )}
    >
      <BaseRadio.Indicator className="size-2.5 rounded-control bg-action data-disabled:bg-text-disabled data-unchecked:hidden" />
    </BaseRadio.Root>
  );
}

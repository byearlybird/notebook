import { Checkbox as BaseCheckbox } from "@base-ui/react/checkbox";
import { CheckIcon, MinusIcon } from "@phosphor-icons/react";
import { cx } from "class-variance-authority";

export interface CheckboxProps extends Omit<BaseCheckbox.Root.Props, "className"> {
  className?: string;
}

/**
 * The box alone. Label it by wrapping both in a `<label>`, or by placing it in
 * a `Field` beside a `FieldLabel`.
 */
export function Checkbox({ className, ...props }: CheckboxProps) {
  return (
    <BaseCheckbox.Root
      {...props}
      className={cx(
        "inline-flex size-5 shrink-0 items-center justify-center rounded-content border border-border-strong text-on-fill transition-colors duration-150 outline-none hover:not-data-disabled:not-data-checked:border-text-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring data-checked:border-action data-checked:bg-action data-disabled:cursor-not-allowed data-disabled:border-border data-disabled:bg-fill-disabled data-disabled:text-text-disabled data-indeterminate:border-action data-indeterminate:bg-action data-invalid:border-danger motion-reduce:transition-none",
        className,
      )}
    >
      <BaseCheckbox.Indicator className="group/indicator flex data-unchecked:hidden [&>svg]:size-3.5">
        <CheckIcon className="group-data-indeterminate/indicator:hidden" weight="bold" />
        <MinusIcon className="hidden group-data-indeterminate/indicator:block" weight="bold" />
      </BaseCheckbox.Indicator>
    </BaseCheckbox.Root>
  );
}

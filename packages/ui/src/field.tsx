import { Field as BaseField } from "@base-ui/react/field";
import { cx } from "class-variance-authority";

export interface FieldProps extends Omit<BaseField.Root.Props, "className"> {
  className?: string;
}

/**
 * Associates a control with its label, description, and error. Base UI wires
 * the ids and `aria-*` links, and carries validity down to the control as
 * `data-invalid`.
 */
export function Field({ className, ...props }: FieldProps) {
  return <BaseField.Root {...props} className={cx("flex min-w-0 flex-col gap-2", className)} />;
}

export interface FieldLabelProps extends Omit<BaseField.Label.Props, "className"> {
  className?: string;
}

export function FieldLabel({ className, ...props }: FieldLabelProps) {
  return (
    <BaseField.Label
      {...props}
      className={cx(
        "font-display text-label font-medium text-text data-disabled:text-text-disabled",
        className,
      )}
    />
  );
}

export interface FieldDescriptionProps extends Omit<BaseField.Description.Props, "className"> {
  className?: string;
}

export function FieldDescription({ className, ...props }: FieldDescriptionProps) {
  return (
    <BaseField.Description {...props} className={cx("text-caption text-text-muted", className)} />
  );
}

export interface FieldErrorProps extends Omit<BaseField.Error.Props, "className"> {
  className?: string;
}

export function FieldError({ className, ...props }: FieldErrorProps) {
  return <BaseField.Error {...props} className={cx("text-caption text-danger", className)} />;
}

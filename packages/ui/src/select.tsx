import { Select as BaseSelect } from "@base-ui/react/select";
import { CaretDownIcon, CheckIcon } from "@phosphor-icons/react";
import { cx } from "class-variance-authority";

import { optionVariants, popupVariants } from "./popup";

export const Select = BaseSelect.Root;

export interface SelectLabelProps extends Omit<BaseSelect.Label.Props, "className"> {
  className?: string;
}

/** Reads as a `FieldLabel`; use it when the select isn't inside a `Field`. */
export function SelectLabel({ className, ...props }: SelectLabelProps) {
  return (
    <BaseSelect.Label
      {...props}
      className={cx("font-display text-label font-medium text-text", className)}
    />
  );
}

export interface SelectTriggerProps extends Omit<BaseSelect.Trigger.Props, "className"> {
  className?: string;
}

/**
 * The closed control: shaped and filled like `Input`, so a form of mixed
 * fields reads as one set. Put a `SelectValue` inside it; the chevron is drawn
 * here.
 */
export function SelectTrigger({ children, className, ...props }: SelectTriggerProps) {
  return (
    <BaseSelect.Trigger
      {...props}
      className={cx(
        "group/select inline-flex min-h-10 w-full min-w-0 items-center justify-between gap-3 rounded-control border border-border bg-surface-hover ps-4 pe-3 text-start text-body text-text transition-colors duration-150 ease-in-out outline-none select-none hover:not-data-disabled:border-border-strong focus-visible:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring data-disabled:cursor-not-allowed data-disabled:bg-fill-disabled data-disabled:text-text-disabled data-invalid:border-danger data-popup-open:border-accent motion-reduce:transition-none",
        className,
      )}
    >
      {children}
      <BaseSelect.Icon className="inline-flex size-4 shrink-0 text-text-muted transition-transform duration-150 group-data-popup-open/select:rotate-180 motion-reduce:transition-none [&>svg]:size-full">
        <CaretDownIcon />
      </BaseSelect.Icon>
    </BaseSelect.Trigger>
  );
}

export interface SelectValueProps extends Omit<BaseSelect.Value.Props, "className"> {
  className?: string;
}

export function SelectValue({ className, ...props }: SelectValueProps) {
  return (
    <BaseSelect.Value
      {...props}
      className={cx("truncate data-placeholder:text-text-disabled", className)}
    />
  );
}

export interface SelectPopupProps extends Omit<BaseSelect.Popup.Props, "className"> {
  className?: string;
  /** Where the list is portalled to. Defaults to `document.body`. */
  container?: BaseSelect.Portal.Props["container"];
}

/**
 * The listbox, opened below the trigger rather than over it, so it reads the
 * same as `MenuPopup` and `ComboboxPopup`.
 */
export function SelectPopup({ children, className, container, ...props }: SelectPopupProps) {
  return (
    <BaseSelect.Portal container={container}>
      <BaseSelect.Positioner
        alignItemWithTrigger={false}
        className="z-50 outline-none"
        sideOffset={8}
      >
        <BaseSelect.Popup {...props} className={popupVariants({ className })}>
          <BaseSelect.List>{children}</BaseSelect.List>
        </BaseSelect.Popup>
      </BaseSelect.Positioner>
    </BaseSelect.Portal>
  );
}

export interface SelectItemProps extends Omit<BaseSelect.Item.Props, "className"> {
  className?: string;
}

/** One option. Its children are the label; the check for the chosen one is drawn here. */
export function SelectItem({ children, className, ...props }: SelectItemProps) {
  return (
    <BaseSelect.Item {...props} className={optionVariants({ className })}>
      <BaseSelect.ItemText>{children}</BaseSelect.ItemText>
      <BaseSelect.ItemIndicator className="ms-auto inline-flex text-accent [&>svg]:size-4">
        <CheckIcon />
      </BaseSelect.ItemIndicator>
    </BaseSelect.Item>
  );
}

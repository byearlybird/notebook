import { Combobox as BaseCombobox } from "@base-ui/react/combobox";
import { CaretDownIcon, CheckIcon } from "@phosphor-icons/react";
import { cx } from "class-variance-authority";

import { Input, InputAction, InputGroup } from "./input.tsx";
import { optionVariants, popupVariants } from "./popup.ts";

export const Combobox = BaseCombobox.Root;
export const ComboboxList = BaseCombobox.List;

export interface ComboboxInputProps extends Omit<BaseCombobox.Input.Props, "className"> {
  className?: string;
}

/**
 * The text field and its disclosure chevron, assembled from `InputGroup`,
 * `Input`, and `InputAction` so it is indistinguishable from any other
 * adorned input. Props go to the input itself.
 */
export function ComboboxInput(props: ComboboxInputProps) {
  return (
    <BaseCombobox.InputGroup render={<InputGroup />}>
      <BaseCombobox.Input {...props} render={<Input />} />
      <BaseCombobox.Trigger aria-label="Show options" render={<InputAction />}>
        <CaretDownIcon />
      </BaseCombobox.Trigger>
    </BaseCombobox.InputGroup>
  );
}

export interface ComboboxPopupProps extends Omit<BaseCombobox.Popup.Props, "className"> {
  className?: string;
  /** Where the list is portalled to. Defaults to `document.body`. */
  container?: BaseCombobox.Portal.Props["container"];
}

/** The floating panel. Put a `ComboboxEmpty` and a `ComboboxList` inside it. */
export function ComboboxPopup({ className, container, ...props }: ComboboxPopupProps) {
  return (
    <BaseCombobox.Portal container={container}>
      <BaseCombobox.Positioner className="z-50 outline-none" sideOffset={8}>
        <BaseCombobox.Popup {...props} className={popupVariants({ className })} />
      </BaseCombobox.Positioner>
    </BaseCombobox.Portal>
  );
}

export interface ComboboxEmptyProps extends Omit<BaseCombobox.Empty.Props, "className"> {
  className?: string;
}

/** Shown only while the filter matches nothing; collapses to nothing otherwise. */
export function ComboboxEmpty({ className, ...props }: ComboboxEmptyProps) {
  return (
    <BaseCombobox.Empty
      {...props}
      className={cx("px-3 py-2 text-control text-text-muted empty:hidden", className)}
    />
  );
}

export interface ComboboxItemProps extends Omit<BaseCombobox.Item.Props, "className"> {
  className?: string;
}

/** One option. Its children are the label; the check for the chosen one is drawn here. */
export function ComboboxItem({ children, className, ...props }: ComboboxItemProps) {
  return (
    <BaseCombobox.Item {...props} className={optionVariants({ className })}>
      {children}
      <BaseCombobox.ItemIndicator className="ms-auto inline-flex text-accent [&>svg]:size-4">
        <CheckIcon />
      </BaseCombobox.ItemIndicator>
    </BaseCombobox.Item>
  );
}

import { CheckIcon, CaretDownIcon } from "@phosphor-icons/react";
import { Combobox as BaseCombobox } from "@base-ui/react/combobox";
import { cx } from "class-variance-authority";

import { Input, InputAction, InputGroup } from "./input";
import { optionVariants, popupVariants } from "./popup";

export const Combobox = BaseCombobox.Root;
export const ComboboxList = BaseCombobox.List;

export interface ComboboxInputProps extends Omit<BaseCombobox.Input.Props, "className"> {
  className?: string;
}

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
}

export function ComboboxPopup({ className, ...props }: ComboboxPopupProps) {
  return (
    <BaseCombobox.Portal>
      <BaseCombobox.Positioner className="z-70 outline-none" sideOffset={8}>
        <BaseCombobox.Popup {...props} className={popupVariants({ className })} />
      </BaseCombobox.Positioner>
    </BaseCombobox.Portal>
  );
}

export interface ComboboxEmptyProps extends Omit<BaseCombobox.Empty.Props, "className"> {
  className?: string;
}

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

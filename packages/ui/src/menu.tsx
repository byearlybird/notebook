import { Menu as BaseMenu } from "@base-ui/react/menu";
import type { VariantProps } from "class-variance-authority";
import { cx } from "class-variance-authority";

import { optionVariants, popupVariants } from "./popup";

// Unstyled, as with `DialogTrigger`: `<MenuTrigger render={<Button />}>`.
export const Menu = BaseMenu.Root;
export const MenuTrigger = BaseMenu.Trigger;

export interface MenuPopupProps extends Omit<BaseMenu.Popup.Props, "className"> {
  align?: BaseMenu.Positioner.Props["align"];
  className?: string;
  side?: BaseMenu.Positioner.Props["side"];
}

/** The floating list, with the portal and positioner that anchor it to the trigger. */
export function MenuPopup({
  align = "start",
  className,
  side = "bottom",
  ...props
}: MenuPopupProps) {
  return (
    <BaseMenu.Portal>
      <BaseMenu.Positioner align={align} className="z-70 outline-none" side={side} sideOffset={8}>
        <BaseMenu.Popup {...props} className={popupVariants({ className })} />
      </BaseMenu.Positioner>
    </BaseMenu.Portal>
  );
}

export interface MenuItemProps
  extends Omit<BaseMenu.Item.Props, "className">, VariantProps<typeof optionVariants> {
  className?: string;
}

/**
 * One action. A leading icon goes in as a child `svg`; `intent="danger"` is
 * for the destructive item, which belongs last, after a separator.
 */
export function MenuItem({ className, intent, ...props }: MenuItemProps) {
  return (
    <BaseMenu.Item
      {...props}
      className={optionVariants({
        intent,
        className: cx("[&>svg]:text-text-muted data-highlighted:[&>svg]:text-current", className),
      })}
    />
  );
}

export interface MenuSeparatorProps extends Omit<BaseMenu.Separator.Props, "className"> {
  className?: string;
}

export function MenuSeparator({ className, ...props }: MenuSeparatorProps) {
  return <BaseMenu.Separator {...props} className={cx("-mx-1 my-1 h-px bg-border", className)} />;
}

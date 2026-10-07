import { Menu as BaseMenu } from "@base-ui/react/menu";
import type { VariantProps } from "class-variance-authority";
import { cx } from "class-variance-authority";

import { optionVariants, popupVariants } from "./popup.ts";

// Unstyled, as with `DialogTrigger`: `<MenuTrigger render={<Button />}>`.
export const Menu = BaseMenu.Root;
export const MenuTrigger = BaseMenu.Trigger;

export interface MenuPopupProps extends Omit<BaseMenu.Popup.Props, "className"> {
  align?: BaseMenu.Positioner.Props["align"];
  className?: string;
  /** Where the menu is portalled to. Defaults to `document.body`. */
  container?: BaseMenu.Portal.Props["container"];
  side?: BaseMenu.Positioner.Props["side"];
  sideOffset?: BaseMenu.Positioner.Props["sideOffset"];
}

/** The floating list, with the portal and positioner that anchor it to the trigger. */
export function MenuPopup({
  align = "start",
  className,
  container,
  side = "bottom",
  sideOffset = 8,
  ...props
}: MenuPopupProps) {
  return (
    <BaseMenu.Portal container={container}>
      <BaseMenu.Positioner
        align={align}
        className="z-50 outline-none"
        side={side}
        sideOffset={sideOffset}
      >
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

export interface MenuLinkItemProps extends Omit<BaseMenu.LinkItem.Props, "className"> {
  className?: string;
}

/** An item that navigates rather than acts; it renders an anchor. */
export function MenuLinkItem({ className, ...props }: MenuLinkItemProps) {
  return (
    <BaseMenu.LinkItem
      {...props}
      className={optionVariants({
        className: cx(
          "no-underline [&>svg]:text-text-muted data-highlighted:[&>svg]:text-current",
          className,
        ),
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

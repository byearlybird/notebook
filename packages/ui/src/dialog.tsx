import { XIcon } from "@phosphor-icons/react";
import { Dialog as BaseDialog } from "@base-ui/react/dialog";
import { cx } from "class-variance-authority";
import type { ReactNode } from "react";

import { Button } from "./button";

// Root, trigger, and close carry no styling of their own. Give a trigger the
// look of a button by rendering one: `<DialogTrigger render={<Button />}>`.
export const Dialog = BaseDialog.Root;
export const DialogTrigger = BaseDialog.Trigger;
export const DialogClose = BaseDialog.Close;

/**
 * The scrim behind a dialog, shared with `SearchPalette`, which places its own popup.
 * Forced because Base UI skips the backdrop of a dialog nested in another overlay (such as
 * a sheet), which left the sheet undimmed beside the dialog.
 */
export function DialogBackdrop() {
  return (
    <BaseDialog.Backdrop
      forceRender
      className="fixed inset-0 z-60 bg-scrim/70 transition-opacity duration-150 ease-out data-ending-style:opacity-0 data-starting-style:opacity-0 motion-reduce:transition-none"
    />
  );
}

export interface DialogPopupProps extends Omit<BaseDialog.Popup.Props, "className"> {
  className?: string;
}

/**
 * The centered panel, together with the portal and the backdrop behind it --
 * the three always travel together, so they are one part here.
 */
export function DialogPopup({ className, ...props }: DialogPopupProps) {
  return (
    <BaseDialog.Portal>
      <DialogBackdrop />
      <BaseDialog.Popup
        {...props}
        className={cx(
          "fixed top-1/2 left-1/2 z-60 max-h-[calc(100dvh-2.5rem)] w-[min(28rem,calc(100vw-2rem))] -translate-1/2 overflow-y-auto rounded-overlay border border-vellum-edge bg-vellum-opaque p-8 text-text shadow-float outline-none transition-[opacity,translate] duration-150 ease-out data-ending-style:translate-y-[calc(-50%+0.75rem)] data-ending-style:opacity-0 data-starting-style:translate-y-[calc(-50%+0.75rem)] data-starting-style:opacity-0 motion-reduce:transition-none",
          className,
        )}
      />
    </BaseDialog.Portal>
  );
}

export interface DialogTitleProps extends Omit<BaseDialog.Title.Props, "className"> {
  className?: string;
}

export function DialogTitle({ className, ...props }: DialogTitleProps) {
  return (
    <BaseDialog.Title
      {...props}
      className={
        // The end padding keeps a long title clear of `DialogCloseButton`.
        cx("mb-2 pe-10 text-heading text-text", className)
      }
    />
  );
}

export interface DialogDescriptionProps extends Omit<BaseDialog.Description.Props, "className"> {
  className?: string;
}

export function DialogDescription({ className, ...props }: DialogDescriptionProps) {
  return (
    <BaseDialog.Description
      {...props}
      className={cx("mb-6 text-body text-text-muted", className)}
    />
  );
}

/** The row of buttons that answers the dialog, at its foot and aligned to the end. */
export function DialogActions({ children }: { children: ReactNode }) {
  return <div className="flex justify-end gap-3">{children}</div>;
}

/** The secondary button in `DialogActions` that closes the dialog without acting: "Cancel" unless told otherwise. */
export function DialogCancel({ children = "Cancel" }: { children?: ReactNode }) {
  return <BaseDialog.Close render={<Button intent="secondary" />}>{children}</BaseDialog.Close>;
}

export type DialogCloseButtonProps = Omit<
  BaseDialog.Close.Props,
  "children" | "className" | "render"
>;

/**
 * The corner × that dismisses the dialog. Leave it out of a dialog that must
 * be answered rather than dismissed.
 */
export function DialogCloseButton(props: DialogCloseButtonProps) {
  return (
    <BaseDialog.Close
      aria-label="Close"
      {...props}
      render={<Button className="absolute top-4 right-4" intent="ghost" size="icon-sm" />}
    >
      <XIcon />
    </BaseDialog.Close>
  );
}

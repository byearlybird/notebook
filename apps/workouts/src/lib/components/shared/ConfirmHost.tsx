import { useStore } from "@nanostores/react";
import {
  Button,
  Dialog,
  DialogClose,
  DialogDescription,
  DialogPopup,
  DialogTitle,
} from "@studio/ui";
import { $confirm, answerConfirm } from "$lib/state/confirm";

/** Renders requests from confirm(); mount once at the app root. */
export function ConfirmHost() {
  const { open, request } = useStore($confirm);

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) answerConfirm(false);
      }}
    >
      <DialogPopup>
        <DialogTitle>{request?.title}</DialogTitle>
        <DialogDescription>{request?.message}</DialogDescription>
        <div className="flex justify-end gap-3">
          <DialogClose render={<Button intent="secondary" />}>Cancel</DialogClose>
          <Button onClick={() => answerConfirm(true)}>{request?.okLabel ?? "OK"}</Button>
        </div>
      </DialogPopup>
    </Dialog>
  );
}

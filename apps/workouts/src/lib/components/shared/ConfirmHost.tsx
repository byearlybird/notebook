import {
  Button,
  Dialog,
  DialogClose,
  DialogDescription,
  DialogPopup,
  DialogTitle,
} from "@studio/ui";
import { confirmStore } from "$lib/state";
import { useSyncExternalStore } from "react";

/** Renders requests from confirm(); mount once at the app root. */
export function ConfirmHost() {
  const { open, request } = useSyncExternalStore(confirmStore.subscribe, confirmStore.getSnapshot);

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) confirmStore.answer(false);
      }}
    >
      <DialogPopup>
        <DialogTitle>{request?.title}</DialogTitle>
        <DialogDescription>{request?.message}</DialogDescription>
        <div className="flex justify-end gap-3">
          <DialogClose render={<Button intent="secondary" />}>Cancel</DialogClose>
          <Button onClick={() => confirmStore.answer(true)}>{request?.okLabel ?? "OK"}</Button>
        </div>
      </DialogPopup>
    </Dialog>
  );
}

import { useStore } from "@nanostores/react";
import {
  Button,
  Dialog,
  DialogActions,
  DialogCancel,
  DialogDescription,
  DialogPopup,
  DialogTitle,
} from "@studio/ui";
import { $confirm, answerConfirm } from "./confirm";

/** Renders requests from confirm(); mount once at the app root. */
export function ConfirmHost() {
  const snapshot = useStore($confirm);
  const request = snapshot.kind === "open" ? snapshot.request : snapshot.last;

  return (
    <Dialog
      open={snapshot.kind === "open"}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) answerConfirm(false);
      }}
    >
      <DialogPopup>
        <DialogTitle>{request?.title}</DialogTitle>
        <DialogDescription>{request?.message}</DialogDescription>
        <DialogActions>
          <DialogCancel />
          <Button onClick={() => answerConfirm(true)}>{request?.okLabel ?? "OK"}</Button>
        </DialogActions>
      </DialogPopup>
    </Dialog>
  );
}

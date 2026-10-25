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
import { $saveFailed } from "./save";

/** Says a local write failed, offering a reload; mount once at the app root, as `UpdatePrompt` is. */
export function SaveFailedDialog() {
  const failed = useStore($saveFailed);

  return (
    <Dialog open={failed} onOpenChange={(open) => $saveFailed.set(open)}>
      <DialogPopup>
        <DialogTitle>A change wasn't saved</DialogTitle>
        <DialogDescription>
          Something you changed couldn't be stored on this device, so it may be gone after a reload.
          Copy anything you need, then reload to try again.
        </DialogDescription>
        <DialogActions>
          <DialogCancel>Dismiss</DialogCancel>
          <Button onClick={() => location.reload()}>Reload</Button>
        </DialogActions>
      </DialogPopup>
    </Dialog>
  );
}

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

/** Says a local write failed, offering to start the page over; mount once at the app root. */
export function SaveFailedDialog() {
  const failed = useStore($saveFailed);

  return (
    <Dialog open={failed} onOpenChange={(open) => $saveFailed.set(open)}>
      <DialogPopup>
        <DialogTitle>A change wasn't saved</DialogTitle>
        <DialogDescription>
          Something you changed couldn't be stored on this device, so it may be gone the next time
          the app opens. Copy anything you need, then restart to try again.
        </DialogDescription>
        <DialogActions>
          <DialogCancel>Dismiss</DialogCancel>
          <Button onClick={() => location.reload()}>Restart</Button>
        </DialogActions>
      </DialogPopup>
    </Dialog>
  );
}

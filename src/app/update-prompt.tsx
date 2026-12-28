import { useStore } from "@nanostores/react";
import {
  Button,
  Dialog,
  DialogActions,
  DialogCancel,
  DialogDescription,
  DialogPopup,
  DialogTitle,
} from "@byearlybird/ui";
import { $pendingUpdate } from "./pending-update";

/** Its own dialog, so it never cancels, or is cancelled by, a question the app is asking. */
export function UpdatePrompt() {
  const update = useStore($pendingUpdate);

  return (
    <Dialog
      open={update !== null}
      onOpenChange={(open) => {
        if (!open) $pendingUpdate.set(null);
      }}
    >
      <DialogPopup>
        <DialogTitle>Update available</DialogTitle>
        <DialogDescription>Reload to get the latest version of Notebook.</DialogDescription>
        <DialogActions>
          <DialogCancel />
          <Button onClick={() => update?.()}>Reload</Button>
        </DialogActions>
      </DialogPopup>
    </Dialog>
  );
}

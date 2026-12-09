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
import type { AppIdentity } from "./app-identity";
import { $pendingUpdate } from "./pending-update";

/**
 * Offers to reload when a new version is waiting; mount once at the app root.
 * Its own dialog, apart from any the app shares between callers, so it never
 * cancels, or is cancelled by, a question the app is asking.
 */
export function UpdatePrompt({ app }: { app: AppIdentity }) {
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
        <DialogDescription>Reload to get the latest version of {app.name}.</DialogDescription>
        <DialogActions>
          <DialogCancel />
          <Button onClick={() => void update?.()}>Reload</Button>
        </DialogActions>
      </DialogPopup>
    </Dialog>
  );
}

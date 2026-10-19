import { useStore } from "@nanostores/react";
import {
  Button,
  Dialog,
  DialogClose,
  DialogDescription,
  DialogPopup,
  DialogTitle,
} from "@studio/ui";
import { $pendingUpdate } from "./pending-update.ts";

/**
 * Offers to reload when a new version is waiting; mount once at the app root.
 * Separate from any confirm dialog host, such as workouts' ConfirmHost, so it
 * never cancels, or is cancelled by, a confirm() in progress.
 */
export function UpdatePrompt({ appName }: { appName: string }) {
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
        <DialogDescription>Reload to get the latest version of {appName}.</DialogDescription>
        <div className="flex justify-end gap-3">
          <DialogClose render={<Button intent="secondary" />}>Cancel</DialogClose>
          <Button onClick={() => void update?.()}>Reload</Button>
        </div>
      </DialogPopup>
    </Dialog>
  );
}

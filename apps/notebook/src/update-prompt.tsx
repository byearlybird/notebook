import { useStore } from "@nanostores/react";
import {
  Button,
  Dialog,
  DialogClose,
  DialogDescription,
  DialogPopup,
  DialogTitle,
} from "@studio/ui";
import { $pendingUpdate } from "./pwa.ts";

/** Offers to reload when a new version is waiting; mount once at the app root. */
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
        <div className="flex justify-end gap-3">
          <DialogClose render={<Button intent="secondary" />}>Cancel</DialogClose>
          <Button onClick={() => void update?.()}>Reload</Button>
        </div>
      </DialogPopup>
    </Dialog>
  );
}

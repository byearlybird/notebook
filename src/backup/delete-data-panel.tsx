import { TrashIcon } from "@phosphor-icons/react";
import { Button, Dialog, DialogCancel, Message } from "@byearlybird/ui";
import { useState } from "react";
import { DialogForm } from "../shared/dialog-form";
import { useNotebook } from "../use-notebook";

export function DeleteDataPanel() {
  const db = useNotebook();
  const [status, setStatus] = useState<"idle" | "confirming" | "done">("idle");

  async function deleteEverything() {
    try {
      await db.mutate.deleteAllData();
    } catch (error) {
      console.error("Failed to delete the notebook's data", error);
      return "Couldn't delete your data, so nothing changed. Try again.";
    }
    setStatus("done");
  }

  return (
    <div className="flex flex-col items-start gap-3">
      <p className="text-caption text-text-muted">
        Deletes every entry, habit and recap in this notebook. Back up first to keep a copy.
      </p>
      <Button intent="outline-danger" size="sm" onClick={() => setStatus("confirming")}>
        <TrashIcon aria-hidden="true" />
        Delete all data
      </Button>
      {status === "done" && <Message tone="muted">All data deleted.</Message>}
      <Dialog
        open={status === "confirming"}
        onOpenChange={(open) => {
          if (!open) setStatus("idle");
        }}
      >
        <DialogForm
          title="Delete all data?"
          description="Every entry, habit and recap in this notebook will be deleted on this device and, if you sync, on your other devices. This can't be undone. Back up first to keep a copy."
          submitLabel="Delete everything"
          intent="danger"
          secondaryAction={<DialogCancel />}
          onSubmit={deleteEverything}
        />
      </Dialog>
    </div>
  );
}

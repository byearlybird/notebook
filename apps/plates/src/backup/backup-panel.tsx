import { DownloadSimpleIcon, TrashIcon, UploadSimpleIcon } from "@phosphor-icons/react";
import {
  Button,
  Dialog,
  DialogActions,
  DialogCancel,
  DialogDescription,
  DialogPopup,
  DialogTitle,
  Message,
} from "@byearlybird/ui";
import { describeParseError, localDayKey, parseJSON } from "@studio/utils";
import { useRef, useState } from "react";
import { usePlates } from "../plates";
import { backUpPlates, parsePlatesBackup } from "./backup";
import type { PlatesBackup } from "./backup";

type BackupStatus =
  | { readonly kind: "idle" }
  | { readonly kind: "confirming-delete" }
  | { readonly kind: "confirming-restore"; readonly backup: PlatesBackup; readonly from: string }
  | { readonly kind: "busy" }
  | { readonly kind: "done"; readonly message: string }
  | { readonly kind: "failed"; readonly message: string };

export function BackupPanel() {
  const db = usePlates();
  const fileInput = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<BackupStatus>({ kind: "idle" });
  const busy = status.kind === "busy";

  async function backUp() {
    setStatus({ kind: "busy" });
    try {
      const { backup, skipped } = backUpPlates(await db.query.meals());
      downloadJSON(`plates-${localDayKey(new Date())}.json`, JSON.stringify(backup, null, 2));
      if (skipped.length === 0) {
        setStatus({ kind: "idle" });
        return;
      }
      console.error("Left meals out of the backup", skipped);
      setStatus({ kind: "done", message: describeSkipped(skipped.length) });
    } catch (error) {
      console.error("Failed to back up meals", error);
      setStatus({ kind: "failed", message: "Couldn't back up your meals." });
    }
  }

  async function readBackup(file: File) {
    setStatus({ kind: "busy" });
    let text: string;
    try {
      text = await file.text();
    } catch (error) {
      console.error("Failed to read the backup file", error);
      setStatus({ kind: "failed", message: `Couldn't read ${file.name}.` });
      return;
    }
    const json = parseJSON(text, "backup file");
    if (!json.ok) {
      setStatus({ kind: "failed", message: `${file.name} isn't a JSON file.` });
      return;
    }
    const backup = parsePlatesBackup(json.value);
    if (!backup.ok) {
      setStatus({
        kind: "failed",
        message: `Couldn't restore ${file.name}: ${describeParseError(backup.error)}.`,
      });
      return;
    }
    setStatus({ kind: "confirming-restore", backup: backup.value, from: file.name });
  }

  async function restore({ backup, from }: { backup: PlatesBackup; from: string }) {
    setStatus({ kind: "busy" });
    try {
      await db.mutate.restoreMeals(backup.meals);
      setStatus({ kind: "done", message: `Restored ${from}.` });
    } catch (error) {
      console.error("Failed to restore meals", error);
      setStatus({ kind: "failed", message: `Couldn't restore ${from}.` });
    }
  }

  async function deleteEverything() {
    setStatus({ kind: "busy" });
    try {
      await db.mutate.removeAll();
      setStatus({ kind: "done", message: "All meals deleted." });
    } catch (error) {
      console.error("Failed to delete every meal", error);
      setStatus({
        kind: "failed",
        message: "Couldn't delete your meals.",
      });
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="text-caption text-text-muted">
        A backup saves every meal and snack to a JSON file. Restoring one replaces the meals here
        with the file's.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button intent="secondary" size="sm" disabled={busy} onClick={() => void backUp()}>
          <DownloadSimpleIcon aria-hidden="true" />
          Back up
        </Button>
        <Button
          intent="secondary"
          size="sm"
          disabled={busy}
          onClick={() => fileInput.current?.click()}
        >
          <UploadSimpleIcon aria-hidden="true" />
          Restore backup
        </Button>
        <Button
          intent="outline-danger"
          size="sm"
          disabled={busy}
          onClick={() => setStatus({ kind: "confirming-delete" })}
        >
          <TrashIcon aria-hidden="true" />
          Delete all data
        </Button>
        <input
          ref={fileInput}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            // Cleared so choosing the same file again still fires a change.
            event.target.value = "";
            if (file) void readBackup(file);
          }}
        />
      </div>
      {status.kind === "done" && <Message tone="muted">{status.message}</Message>}
      {status.kind === "failed" && <Message tone="danger">{status.message}</Message>}
      <Dialog
        open={status.kind === "confirming-delete"}
        onOpenChange={(open) => {
          if (!open) setStatus({ kind: "idle" });
        }}
      >
        <DialogPopup>
          <DialogTitle>Delete all data?</DialogTitle>
          <DialogDescription>
            Every meal and snack will be deleted on this device and, if you sync, on your other
            devices. This can't be undone. Back up first to keep a copy.
          </DialogDescription>
          <DialogActions>
            <DialogCancel />
            <Button intent="danger" onClick={() => void deleteEverything()}>
              Delete everything
            </Button>
          </DialogActions>
        </DialogPopup>
      </Dialog>
      <Dialog
        open={status.kind === "confirming-restore"}
        onOpenChange={(open) => {
          if (!open) setStatus({ kind: "idle" });
        }}
      >
        <DialogPopup>
          <DialogTitle>Restore this backup?</DialogTitle>
          <DialogDescription>
            Every meal and snack here will be replaced by those in the backup, on this device and,
            if you sync, on your other devices. This can't be undone.
          </DialogDescription>
          <DialogActions>
            <DialogCancel />
            <Button
              intent="danger"
              onClick={() => {
                if (status.kind === "confirming-restore") void restore(status);
              }}
            >
              Restore backup
            </Button>
          </DialogActions>
        </DialogPopup>
      </Dialog>
    </div>
  );
}

function describeSkipped(count: number): string {
  return count === 1
    ? "Backed up, but 1 meal was damaged and left out."
    : `Backed up, but ${count} meals were damaged and left out.`;
}

function downloadJSON(name: string, text: string): void {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  link.download = name;
  link.click();
  // Safari starts the download after the click returns, so the URL outlives it a moment.
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

import {
  DownloadSimpleIcon,
  FileTextIcon,
  TrashIcon,
  UploadSimpleIcon,
} from "@phosphor-icons/react";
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
import { useRef, useState } from "react";
import { plural } from "../utils/plural";
import { localDayKey } from "../utils/date";
import { useNotebook } from "../use-notebook";
import { useNotebooks } from "../notebooks/use-notebooks";
import { NotebookBackupSchema } from "../libs/backup/backup-schema";
import { notebookMarkdown } from "./notebook-markdown";
import type { NotebookBackup } from "../libs/backup/backup-schema";

type BackupStatus =
  | { readonly kind: "idle" }
  | { readonly kind: "confirming-delete" }
  | { readonly kind: "confirming-restore"; readonly backup: NotebookBackup; readonly from: string }
  | { readonly kind: "busy" }
  | { readonly kind: "done"; readonly message: string }
  | { readonly kind: "failed"; readonly message: string };

export function BackupPanel() {
  const db = useNotebook();
  const { open } = useNotebooks();
  const fileInput = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<BackupStatus>({ kind: "idle" });
  const busy = status.kind === "busy";

  async function backUp() {
    setStatus({ kind: "busy" });
    try {
      const { backup, skipped } = await db.query.backUpNotebook();
      downloadFile(
        `${notebookSlug(open.name)}-backup-${localDayKey(new Date())}.json`,
        JSON.stringify(backup, null, 2),
        "application/json",
      );
      if (skipped.length === 0) {
        setStatus({ kind: "idle" });
        return;
      }
      console.error("Left records out of the backup", skipped);
      setStatus({
        kind: "done",
        message: `Backed up, but ${plural(skipped.length, "record was", "records were")} damaged and left out.`,
      });
    } catch (error) {
      console.error("Failed to back up the notebook", error);
      setStatus({ kind: "failed", message: "Couldn't back up the notebook." });
    }
  }

  async function exportMarkdown() {
    setStatus({ kind: "busy" });
    try {
      const now = new Date();
      const markdown = notebookMarkdown(open.name, await db.query.markdownSource(), now);
      downloadFile(`${notebookSlug(open.name)}-${localDayKey(now)}.md`, markdown, "text/markdown");
      setStatus({ kind: "idle" });
    } catch (error) {
      console.error("Failed to export the notebook", error);
      setStatus({ kind: "failed", message: "Couldn't export the notebook." });
    }
  }

  async function readBackup(file: File) {
    setStatus({ kind: "busy" });
    let text: string;
    try {
      text = await file.text();
    } catch (error) {
      console.error("Failed to open the backup", error);
      setStatus({ kind: "failed", message: `Couldn't open ${file.name}. Choose it again.` });
      return;
    }
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      setStatus({ kind: "failed", message: `${file.name} isn't a JSON file.` });
      return;
    }
    const backup = NotebookBackupSchema.safeParse(json);
    if (!backup.success) {
      console.error("Failed to read the backup", backup.error);
      setStatus({
        kind: "failed",
        message: `${file.name} isn't a backup this version of Notebook can read.`,
      });
      return;
    }
    setStatus({ kind: "confirming-restore", backup: backup.data, from: file.name });
  }

  async function restore({ backup, from }: { backup: NotebookBackup; from: string }) {
    setStatus({ kind: "busy" });
    try {
      await db.mutate.restoreNotebook(backup);
      setStatus({ kind: "done", message: `Restored ${from}.` });
    } catch (error) {
      console.error("Failed to restore the notebook", error);
      setStatus({
        kind: "failed",
        message: `Couldn't restore ${from}, so nothing changed. Try again.`,
      });
    }
  }

  async function deleteEverything() {
    setStatus({ kind: "busy" });
    try {
      await db.mutate.deleteAllData();
      setStatus({ kind: "done", message: "All data deleted." });
    } catch (error) {
      console.error("Failed to delete the notebook's data", error);
      setStatus({
        kind: "failed",
        message: "Couldn't delete your data, so nothing changed. Try again.",
      });
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="text-caption text-text-muted">
        A backup saves every entry, habit and recap to a JSON file. Restoring one replaces what this
        notebook holds with what the file holds. Export writes your entries and habits, day by day,
        to a Markdown file to read elsewhere.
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
        <Button intent="secondary" size="sm" disabled={busy} onClick={() => void exportMarkdown()}>
          <FileTextIcon aria-hidden="true" />
          Export Markdown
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
            Every entry, habit and recap will be deleted on this device and, if you sync, on your
            other devices. This can't be undone. Back up first to keep a copy.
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
            Every entry, habit and recap in this notebook will be replaced by those in the backup,
            on this device and, if you sync, on your other devices. This can't be undone.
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

/** Names files after the notebook, so those of two notebooks on one day are told apart. */
function notebookSlug(notebookName: string): string {
  const slug = notebookName
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-|-$/g, "");
  return slug || "notebook";
}

function downloadFile(name: string, text: string, type: string): void {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([text], { type }));
  link.download = name;
  link.click();
  // Safari starts the download after the click returns, so the URL outlives it a moment.
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

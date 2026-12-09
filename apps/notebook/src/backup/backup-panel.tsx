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
} from "@studio/ui";
import { describeParseError, localDayKey, parseJSON, plural } from "@studio/utils";
import { useRef, useState } from "react";
import { useNotebook } from "../entries/use-notebook";
import type { ImportCounts } from "./backup-actions";
import { parseNotebookBackup } from "./backup-schema";

type BackupStatus =
  | { readonly kind: "idle" }
  | { readonly kind: "confirming-delete" }
  | { readonly kind: "busy" }
  | { readonly kind: "done"; readonly message: string }
  | { readonly kind: "failed"; readonly message: string };

/** Settings' export and import of the whole notebook as a JSON file, and deleting all of it. */
export function BackupPanel() {
  const db = useNotebook();
  const fileInput = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<BackupStatus>({ kind: "idle" });
  const busy = status.kind === "busy";

  async function exportFile() {
    setStatus({ kind: "busy" });
    try {
      const { backup, skipped } = await db.query.exportNotebook();
      downloadJSON(`notebook-${localDayKey(new Date())}.json`, JSON.stringify(backup, null, 2));
      if (skipped.length === 0) {
        setStatus({ kind: "idle" });
        return;
      }
      console.error("Left records out of the export", skipped);
      setStatus({ kind: "done", message: describeSkipped(skipped.length) });
    } catch (error) {
      console.error("Failed to export the notebook", error);
      setStatus({ kind: "failed", message: "Couldn't export the notebook." });
    }
  }

  async function importFile(file: File) {
    setStatus({ kind: "busy" });
    const json = parseJSON(await file.text(), "backup file");
    if (!json.ok) {
      setStatus({ kind: "failed", message: `${file.name} isn't a JSON file.` });
      return;
    }
    const backup = parseNotebookBackup(json.value);
    if (!backup.ok) {
      setStatus({
        kind: "failed",
        message: `Couldn't import ${file.name}: ${describeParseError(backup.error)}.`,
      });
      return;
    }
    try {
      const counts = await db.mutate.importNotebook(backup.value);
      setStatus({ kind: "done", message: describeImport(counts) });
    } catch (error) {
      console.error("Failed to import the notebook", error);
      setStatus({ kind: "failed", message: `Couldn't import ${file.name}.` });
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
        Export saves every entry, habit and recap to a JSON file. Importing one adds what this
        notebook doesn't already have.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button intent="secondary" size="sm" disabled={busy} onClick={() => void exportFile()}>
          <DownloadSimpleIcon aria-hidden="true" />
          Export
        </Button>
        <Button
          intent="secondary"
          size="sm"
          disabled={busy}
          onClick={() => fileInput.current?.click()}
        >
          <UploadSimpleIcon aria-hidden="true" />
          Import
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
            if (file) void importFile(file);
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
            other devices. This can't be undone. Export first to keep a copy.
          </DialogDescription>
          <DialogActions>
            <DialogCancel />
            <Button intent="danger" onClick={() => void deleteEverything()}>
              Delete everything
            </Button>
          </DialogActions>
        </DialogPopup>
      </Dialog>
    </div>
  );
}

function downloadJSON(name: string, text: string): void {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  link.download = name;
  link.click();
  // Safari starts the download after the click returns, so the URL outlives it a moment.
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function describeSkipped(count: number): string {
  return count === 1
    ? "Exported, but 1 record was damaged and left out."
    : `Exported, but ${count} records were damaged and left out.`;
}

function describeImport({ entries, habits, habitCompletions, recaps }: ImportCounts): string {
  if (entries + habits + habitCompletions + recaps === 0) {
    return "Nothing to add: it's all here already.";
  }
  const added: string[] = [];
  if (entries > 0) added.push(plural(entries, "entry", "entries"));
  if (habits > 0) added.push(plural(habits, "habit"));
  if (habitCompletions > 0) added.push(plural(habitCompletions, "habit check-in"));
  if (recaps > 0) added.push(plural(recaps, "recap"));
  return `Added ${added.join(", ")}.`;
}

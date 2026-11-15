import { DownloadSimpleIcon, TrashIcon, UploadSimpleIcon } from "@phosphor-icons/react";
import {
  Button,
  Dialog,
  DialogActions,
  DialogCancel,
  DialogDescription,
  DialogPopup,
  DialogTitle,
} from "@studio/ui";
import { describeParseError, localDayKey, parseJSON } from "@studio/utils";
import { save as chooseSavePath } from "@tauri-apps/plugin-dialog";
import { writeTextFile } from "@tauri-apps/plugin-fs";
import { useRef, useState } from "react";
import { useNotebookSpace } from "../entries/use-notebook";
import { deleteAllData, exportNotebook, importNotebook } from "./backup-actions";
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
  const space = useNotebookSpace();
  const fileInput = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<BackupStatus>({ kind: "idle" });
  const busy = status.kind === "busy";

  async function exportFile() {
    setStatus({ kind: "busy" });
    try {
      const { backup, skipped } = await exportNotebook(space);
      const saved = await saveFile(
        `notebook-${localDayKey(new Date())}.json`,
        JSON.stringify(backup, null, 2),
      );
      if (!saved || skipped.length === 0) {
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
      const counts = await importNotebook(space, backup.value);
      setStatus({ kind: "done", message: describeImport(counts) });
    } catch (error) {
      console.error("Failed to import the notebook", error);
      setStatus({ kind: "failed", message: `Couldn't import ${file.name}.` });
    }
  }

  async function deleteEverything() {
    setStatus({ kind: "busy" });
    try {
      await deleteAllData(space);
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
      {status.kind === "done" && (
        <p role="status" className="text-caption text-text-muted">
          {status.message}
        </p>
      )}
      {status.kind === "failed" && (
        <p role="alert" className="text-caption text-danger">
          {status.message}
        </p>
      )}
      <Dialog
        open={status.kind === "confirming-delete"}
        onOpenChange={(open) => {
          if (!open) setStatus({ kind: "idle" });
        }}
      >
        <DialogPopup>
          <DialogTitle>Delete all data?</DialogTitle>
          <DialogDescription>
            Every entry, habit, recap and calendar will be deleted on this device and, if you sync,
            on your other devices. This can't be undone. Export first to keep a copy.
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
  if (entries > 0) added.push(`${entries} ${entries === 1 ? "entry" : "entries"}`);
  if (habits > 0) added.push(`${habits} ${habits === 1 ? "habit" : "habits"}`);
  if (habitCompletions > 0) {
    added.push(`${habitCompletions} habit ${habitCompletions === 1 ? "check-in" : "check-ins"}`);
  }
  if (recaps > 0) added.push(`${recaps} ${recaps === 1 ? "recap" : "recaps"}`);
  return `Added ${added.join(", ")}.`;
}

/**
 * Asks where to save `text`, suggesting `name`, and writes it there; false when the user
 * cancels. The system's dialog, since the webview ignores a download link. Choosing a path
 * in it is what lets the page write there (src-tauri/capabilities/default.json).
 */
async function saveFile(name: string, text: string): Promise<boolean> {
  const path = await chooseSavePath({
    defaultPath: name,
    filters: [{ name: "JSON", extensions: ["json"] }],
  });
  if (path === null) return false;
  await writeTextFile(path, text);
  return true;
}

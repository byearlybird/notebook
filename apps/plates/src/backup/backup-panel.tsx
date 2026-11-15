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
import { usePlatesSpace } from "../db";
import { deleteAllMeals, exportPlates, importPlates, parsePlatesBackup } from "./backup";

type BackupStatus =
  | { readonly kind: "idle" }
  | { readonly kind: "confirming-delete" }
  | { readonly kind: "busy" }
  | { readonly kind: "done"; readonly message: string }
  | { readonly kind: "failed"; readonly message: string };

/** Settings' export of every meal to a JSON file, import of one back, and deleting them all. */
export function BackupPanel() {
  const space = usePlatesSpace();
  const fileInput = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<BackupStatus>({ kind: "idle" });
  const busy = status.kind === "busy";

  async function exportFile() {
    setStatus({ kind: "busy" });
    try {
      const { backup, skipped } = await exportPlates(space);
      const saved = await saveFile(
        `plates-${localDayKey(new Date())}.json`,
        JSON.stringify(backup, null, 2),
      );
      if (!saved || skipped.length === 0) {
        setStatus({ kind: "idle" });
        return;
      }
      console.error("Left meals out of the export", skipped);
      setStatus({ kind: "done", message: describeSkipped(skipped.length) });
    } catch (error) {
      console.error("Failed to export meals", error);
      setStatus({ kind: "failed", message: "Couldn't export your meals." });
    }
  }

  async function importFile(file: File) {
    setStatus({ kind: "busy" });
    let text: string;
    try {
      text = await file.text();
    } catch (error) {
      console.error("Failed to read the file to import", error);
      setStatus({ kind: "failed", message: `Couldn't read ${file.name}.` });
      return;
    }
    const json = parseJSON(text, "export file");
    if (!json.ok) {
      setStatus({ kind: "failed", message: `${file.name} isn't a JSON file.` });
      return;
    }
    const backup = parsePlatesBackup(json.value);
    if (!backup.ok) {
      setStatus({
        kind: "failed",
        message: `Couldn't import ${file.name}: ${describeParseError(backup.error)}.`,
      });
      return;
    }
    try {
      const added = await importPlates(space, backup.value);
      setStatus({ kind: "done", message: describeImport(added) });
    } catch (error) {
      console.error("Failed to import meals", error);
      setStatus({ kind: "failed", message: `Couldn't import ${file.name}.` });
    }
  }

  async function deleteEverything() {
    setStatus({ kind: "busy" });
    try {
      await deleteAllMeals(space);
      setStatus({ kind: "done", message: "All meals deleted." });
    } catch (error) {
      console.error("Failed to delete every meal", error);
      setStatus({
        kind: "failed",
        message: "Couldn't delete all your meals. Try again to delete the rest.",
      });
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="text-caption text-text-muted">
        Export saves every meal and snack to a JSON file. Importing one adds the meals that aren't
        here already.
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
            Every meal and snack will be deleted on this device and, if you sync, on your other
            devices. This can't be undone. Export first to keep a copy.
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
    ? "Exported, but 1 meal was damaged and left out."
    : `Exported, but ${count} meals were damaged and left out.`;
}

function describeImport(added: number): string {
  if (added === 0) return "Nothing to add: it's all here already.";
  return added === 1 ? "Added 1 meal." : `Added ${added} meals.`;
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

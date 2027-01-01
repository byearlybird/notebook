import { invoke } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { check } from "@tauri-apps/plugin-updater";
import type { Update } from "@tauri-apps/plugin-updater";
import { $pendingUpdate } from "../app/pending-update";

const CHECK_INTERVAL_MS = 60 * 60 * 1000;
const DOWNLOAD_PAGE_URL = "https://github.com/byearlybird/notebook/releases/latest";

/** Checks at launch and hourly, until a new version is downloaded and waiting. */
export async function startMacUpdates(): Promise<void> {
  const update = await downloadUpdate();
  if (update === null) {
    setTimeout(() => void startMacUpdates(), CHECK_INTERVAL_MS);
    return;
  }
  $pendingUpdate.set(() => void installAndRestart(update));
}

async function downloadUpdate(): Promise<Update | null> {
  try {
    const update = await check();
    await update?.download();
    return update;
  } catch (error) {
    // Often only offline, so the next check may work
    console.warn("Could not check for a new version", error);
    return null;
  }
}

async function installAndRestart(update: Update): Promise<void> {
  try {
    await update.install();
    await invoke("restart");
  } catch (error) {
    console.error("Could not install the new version", error);
    $pendingUpdate.set(null);
    await openUrl(DOWNLOAD_PAGE_URL);
  }
}

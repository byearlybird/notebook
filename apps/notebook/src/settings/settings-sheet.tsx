import { useStore } from "@nanostores/react";
import { AccountPanel } from "@studio/app";
import { Sheet } from "@studio/ui";
import { BackupPanel } from "../backup/backup-panel";
import { CalendarPanel } from "../calendar/calendar-panel";
import { NOTEBOOK_APP } from "../db";
import { $settingsOpen } from "./settings-state";

/**
 * Settings over the tab, opened from the nav sidebar or, on a phone, Home's top
 * bar: a full-height sheet on a phone, a wide drawer on a wide screen.
 */
export function SettingsSheet() {
  const open = useStore($settingsOpen);
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => $settingsOpen.set(next)}
      title="Settings"
      size="large"
    >
      <div className="flex flex-col gap-8">
        <section aria-labelledby="settings-account" className="flex flex-col items-start gap-3">
          <h2 id="settings-account" className="text-caption font-medium text-text-muted">
            Account
          </h2>
          <AccountPanel app={NOTEBOOK_APP} />
        </section>
        <section aria-labelledby="settings-calendars" className="flex flex-col gap-3">
          <h2 id="settings-calendars" className="text-caption font-medium text-text-muted">
            Calendars
          </h2>
          <CalendarPanel />
        </section>
        <section aria-labelledby="settings-data" className="flex flex-col gap-3">
          <h2 id="settings-data" className="text-caption font-medium text-text-muted">
            Data
          </h2>
          <BackupPanel />
        </section>
      </div>
    </Sheet>
  );
}

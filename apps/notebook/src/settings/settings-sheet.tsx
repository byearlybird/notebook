import { platform } from "#platform";
import { useStore } from "@nanostores/react";
import { AccountPanel } from "@studio/app";
import { Card, Sheet } from "@studio/ui";
import { BackupPanel } from "../backup/backup-panel";
import { CalendarPanel } from "../calendar/calendar-panel";
import { NOTEBOOK_APP } from "../notebook-app";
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
      <div className="flex flex-col gap-3">
        <Card
          render={<section aria-labelledby="settings-account" />}
          className="items-start gap-3 p-4"
        >
          <h2 id="settings-account" className="text-subhead">
            Account
          </h2>
          <AccountPanel app={NOTEBOOK_APP} />
        </Card>
        {platform.calendar !== null && (
          <Card render={<section aria-labelledby="settings-calendars" />} className="gap-3 p-4">
            <h2 id="settings-calendars" className="text-subhead">
              Calendars
            </h2>
            <CalendarPanel />
          </Card>
        )}
        <Card render={<section aria-labelledby="settings-data" />} className="gap-3 p-4">
          <h2 id="settings-data" className="text-subhead">
            Data
          </h2>
          <BackupPanel />
        </Card>
      </div>
    </Sheet>
  );
}

import { useStore } from "@nanostores/react";
import { AccountPanel } from "@studio/app";
import { Sheet } from "@studio/ui";
import { BackupPanel } from "../backup/backup-panel";
import { CalendarPanel } from "../calendar/calendar-panel";
import { NOTEBOOK_APP } from "../notebook-app";
import { SettingsSection } from "./settings-section";
import { $settingsOpen } from "./settings-state";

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
        <SettingsSection title="Account">
          <AccountPanel app={NOTEBOOK_APP} />
        </SettingsSection>
        <SettingsSection title="Calendars">
          <CalendarPanel />
        </SettingsSection>
        <SettingsSection title="Data">
          <BackupPanel />
        </SettingsSection>
      </div>
    </Sheet>
  );
}

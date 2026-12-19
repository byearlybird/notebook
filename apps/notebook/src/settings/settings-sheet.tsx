import { useStore } from "@nanostores/react";
import { AccountPanel } from "@studio/app";
import { Button, Sheet, SheetHeader, SheetPopup } from "@byearlybird/ui";
import { BackupPanel } from "../backup/backup-panel";
import { CalendarPanel } from "../calendar/calendar-panel";
import { NOTEBOOK_APP } from "../notebook-app";
import { $manageNotebooksOpen } from "../notebooks/use-notebooks";
import { SettingsSection } from "./settings-section";
import { $settingsOpen } from "./settings-state";

export function SettingsSheet() {
  const open = useStore($settingsOpen);
  return (
    <Sheet open={open} onOpenChange={(next) => $settingsOpen.set(next)}>
      <SheetPopup size="large">
        <SheetHeader title="Settings" />
        <div className="flex flex-col gap-3">
          <SettingsSection title="Account">
            <AccountPanel app={NOTEBOOK_APP} />
          </SettingsSection>
          <SettingsSection title="Notebooks">
            <p className="text-caption text-text-muted">
              Each notebook keeps its own notes, tasks, habits and calendars. Search covers the open
              one.
            </p>
            <Button
              intent="secondary"
              size="sm"
              aria-haspopup="dialog"
              onClick={() => $manageNotebooksOpen.set(true)}
            >
              Manage notebooks
            </Button>
          </SettingsSection>
          <SettingsSection title="Calendars">
            <CalendarPanel />
          </SettingsSection>
          <SettingsSection title="Data">
            <BackupPanel />
          </SettingsSection>
        </div>
      </SheetPopup>
    </Sheet>
  );
}

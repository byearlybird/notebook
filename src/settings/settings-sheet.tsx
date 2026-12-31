import { useStore } from "@nanostores/react";
import { Button, Sheet, SheetPopup } from "@byearlybird/ui";
import { AccountPanel } from "../account/account-panel";
import { BackupPanel } from "../backup/backup-panel";
import { DeleteDataPanel } from "../backup/delete-data-panel";
import { CalendarPanel } from "../calendar/calendar-panel";
import { NotebookScreen, NotebooksScreen } from "../notebooks/manage-notebooks";
import { SheetTop } from "../shared/sheet-top";
import { absurd } from "../utils/result";
import { SettingsSection } from "./settings-section";
import { $settingsOpen, $settingsScreen } from "./settings-state";
import type { SettingsScreen } from "./settings-state";

export function SettingsSheet() {
  const open = useStore($settingsOpen);
  const screen = useStore($settingsScreen);
  return (
    <Sheet open={open} onOpenChange={(next) => $settingsOpen.set(next)}>
      <SheetPopup size="large">
        <Screen screen={screen} />
      </SheetPopup>
    </Sheet>
  );
}

function Screen({ screen }: { screen: SettingsScreen }) {
  switch (screen.kind) {
    case "main":
      return <MainScreen />;
    case "notebooks":
      return <NotebooksScreen />;
    case "notebook":
      return <NotebookScreen id={screen.id} />;
    default:
      return absurd(screen);
  }
}

function MainScreen() {
  return (
    <>
      <SheetTop title="Settings" />
      <div className="flex flex-col gap-3">
        <SettingsSection title="Account">
          <AccountPanel />
        </SettingsSection>
        <SettingsSection title="Notebooks">
          <p className="text-caption text-text-muted">
            Each notebook keeps its own notes, tasks, habits and calendars.
          </p>
          <Button
            intent="secondary"
            size="sm"
            onClick={() => $settingsScreen.set({ kind: "notebooks" })}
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
        <SettingsSection title="Delete data">
          <DeleteDataPanel />
        </SettingsSection>
      </div>
    </>
  );
}

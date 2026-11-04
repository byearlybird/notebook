import { AccountPanel } from "@studio/app";
import { BackupPanel } from "../backup/backup-panel";
import { CalendarPanel } from "../calendar/calendar-panel";
import { NOTEBOOK_APP } from "../db";
import { TabPage } from "../layout/tab-page";

export function SettingsView() {
  return (
    <TabPage title="Settings" className="max-w-xl gap-8">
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
    </TabPage>
  );
}

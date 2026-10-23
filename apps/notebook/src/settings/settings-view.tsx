import { AccountPanel } from "@studio/app";
import { BackupPanel } from "../backup/backup-panel.tsx";
import { NOTEBOOK_APP } from "../db.ts";
import { TabPage } from "../layout/tab-page.tsx";

export function SettingsView() {
  return (
    <TabPage title="Settings" width="narrow" className="gap-8 pt-5 lg:pt-2">
      <h1 className="font-display text-heading font-semibold max-lg:hidden">Settings</h1>
      <section aria-labelledby="settings-account" className="flex flex-col items-start gap-3">
        <h2 id="settings-account" className="text-caption font-medium text-text-muted">
          Account
        </h2>
        <AccountPanel app={NOTEBOOK_APP} />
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

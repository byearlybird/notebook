import { GearIcon } from "@phosphor-icons/react";
import { AccountPanel } from "@studio/app";
import { Button, Card, Sheet } from "@studio/ui";
import { useState } from "react";
import { BackupPanel } from "../backup/backup-panel";
import { PLATES_APP } from "../plates-app";

/** The header's gear button and the sheet it opens, which holds the account, sync, and export and import */
export function SettingsButton() {
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button
        intent="ghost"
        size="icon"
        aria-label="Settings"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <GearIcon />
      </Button>
      <Sheet open={open} onOpenChange={setOpen} fullHeight title="Settings">
        <div className="flex flex-col gap-3">
          <Card
            render={<section aria-labelledby="settings-account" />}
            className="items-start gap-3 p-4"
          >
            <h2 id="settings-account" className="text-subhead">
              Account
            </h2>
            <AccountPanel app={PLATES_APP} />
          </Card>
          <Card render={<section aria-labelledby="settings-data" />} className="gap-3 p-4">
            <h2 id="settings-data" className="text-subhead">
              Data
            </h2>
            <BackupPanel />
          </Card>
        </div>
      </Sheet>
    </>
  );
}

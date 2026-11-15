import { GearIcon } from "@phosphor-icons/react";
import { AccountPanel } from "@studio/app";
import { Button, Sheet } from "@studio/ui";
import { useState } from "react";
import { BackupPanel } from "../backup/backup-panel";
import { PLATES_APP } from "../db";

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
        <div className="flex flex-col gap-8">
          <div className="flex flex-col gap-2">
            <h3 className="text-label font-medium text-text-muted">Account</h3>
            <AccountPanel app={PLATES_APP} />
          </div>
          <div className="flex flex-col gap-2">
            <h3 className="text-label font-medium text-text-muted">Data</h3>
            <BackupPanel />
          </div>
        </div>
      </Sheet>
    </>
  );
}

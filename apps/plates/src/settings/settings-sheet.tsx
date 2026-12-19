import { AccountPanel } from "@studio/app";
import { Card, Sheet, SheetHeader, SheetPopup } from "@byearlybird/ui";
import { BackupPanel } from "../backup/backup-panel";
import { PLATES_APP } from "../plates-app";

export function SettingsSheet({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetPopup size="tall">
        <SheetHeader title="Settings" />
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
      </SheetPopup>
    </Sheet>
  );
}

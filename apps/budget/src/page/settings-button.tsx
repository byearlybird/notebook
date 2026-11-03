import { GearIcon } from "@phosphor-icons/react";
import { AccountPanel } from "@studio/app";
import { Button, Sheet } from "@studio/ui";
import { useState } from "react";
import { BUDGET_APP } from "../db";

/** The gear button and the settings sheet it opens, on phones; desktop shows the account in the sidebar. */
export function SettingsButton() {
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button
        intent="ghost"
        size="icon"
        className="lg:hidden"
        aria-label="Settings"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <GearIcon aria-hidden="true" />
      </Button>
      <Sheet open={open} onOpenChange={setOpen} title="Settings">
        <div className="flex flex-col gap-2">
          <h3 className="font-display text-label font-medium text-text-muted">Account</h3>
          <AccountPanel app={BUDGET_APP} />
        </div>
      </Sheet>
    </>
  );
}

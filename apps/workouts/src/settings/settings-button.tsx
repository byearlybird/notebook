import { Sheet } from "../page/sheet.tsx";
import { WeightUnitSelect } from "./weight-unit-select.tsx";
import { WORKOUTS_APP } from "../db.ts";
import { getDefaultWeightUnit, setDefaultWeightUnit } from "./default-weight-unit.ts";
import { AccountPanel } from "@studio/app";
import { Button, Drawer, DrawerCloseButton, DrawerPopup, DrawerTitle } from "@studio/ui";
import { GearIcon } from "@phosphor-icons/react";
import { useState } from "react";

/** Home's gear button and the settings sheet it opens, on phones; desktop has `SidebarSettings` */
export function SettingsButton() {
  const [open, setOpen] = useState(false);

  return (
    <>
      <GearButton className="lg:hidden" onClick={() => setOpen(true)} />
      <Sheet open={open} onOpenChange={setOpen} title="Settings">
        <div className="flex flex-col gap-6">
          <DefaultWeightUnitSelect />
          <div className="flex flex-col gap-2">
            <h3 className="font-display text-label font-medium text-text-muted">Account</h3>
            <AccountPanel app={WORKOUTS_APP} />
          </div>
        </div>
      </Sheet>
    </>
  );
}

/**
 * The foot of the desktop sidebar, as the notebook lays it out: the account
 * stays in view rather than in settings, since what it asks for, such as
 * unlocking sync, shouldn't wait for settings to open.
 */
export function SidebarSettings() {
  const [open, setOpen] = useState(false);

  return (
    <div className="flex items-start gap-2 border-t border-border pt-4">
      <div className="min-w-0 flex-1">
        <AccountPanel app={WORKOUTS_APP} />
      </div>
      <GearButton onClick={() => setOpen(true)} />
      <Drawer side="left" open={open} onOpenChange={setOpen}>
        <DrawerPopup>
          <DrawerTitle>Settings</DrawerTitle>
          <DrawerCloseButton />
          <DefaultWeightUnitSelect />
        </DrawerPopup>
      </Drawer>
    </div>
  );
}

function GearButton({ className, onClick }: { className?: string; onClick: () => void }) {
  return (
    <Button
      intent="ghost"
      size="icon"
      aria-label="Settings"
      aria-haspopup="dialog"
      className={className}
      onClick={onClick}
    >
      <GearIcon />
    </Button>
  );
}

function DefaultWeightUnitSelect() {
  const [defaultUnit, setDefaultUnit] = useState(getDefaultWeightUnit);

  return (
    <WeightUnitSelect
      label="Default weight unit"
      value={defaultUnit}
      onValueChange={(unit) => {
        setDefaultWeightUnit(unit);
        setDefaultUnit(unit);
      }}
    />
  );
}

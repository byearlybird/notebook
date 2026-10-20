import { GearIcon } from "@phosphor-icons/react";
import { AccountPanel } from "@studio/app";
import { Button, Drawer, DrawerCloseButton, DrawerPopup, DrawerTitle } from "@studio/ui";
import { useState } from "react";
import { BackupPanel } from "./backup/backup-panel.tsx";
import { NOTEBOOK_APP } from "./db.ts";
import { HabitPanel } from "./habits/habit-panel.tsx";
import { MonthCalendar } from "./month-calendar.tsx";

/**
 * The account stays at the foot of the sidebar rather than in settings, since
 * what it asks for, such as unlocking sync, shouldn't wait for settings to open.
 */
export function CalendarSidebar({
  selectedDate,
  today,
  onSelectDate,
}: {
  selectedDate: Date;
  today: Date;
  onSelectDate: (date: Date) => void;
}) {
  const [settingsOpen, setSettingsOpen] = useState(false);

  return (
    <aside
      aria-label="Date navigation"
      className="flex h-full w-72 shrink-0 flex-col border-r border-border bg-surface px-4 pt-4 pb-6 max-lg:hidden"
    >
      <div className="min-h-0 flex-1 overflow-y-auto">
        <MonthCalendar selectedDate={selectedDate} today={today} onSelectDate={onSelectDate} />
      </div>
      <div className="flex items-start gap-2 border-t border-border pt-4">
        <div className="min-w-0 flex-1">
          <AccountPanel app={NOTEBOOK_APP} />
        </div>
        <Button
          intent="ghost"
          size="icon"
          aria-label="Settings"
          aria-haspopup="dialog"
          onClick={() => setSettingsOpen(true)}
        >
          <GearIcon aria-hidden="true" />
        </Button>
      </div>

      <Drawer side="left" open={settingsOpen} onOpenChange={setSettingsOpen}>
        <DrawerPopup>
          <DrawerTitle>Settings</DrawerTitle>
          <DrawerCloseButton />
          <div className="flex flex-col gap-2">
            <h3 className="text-caption font-medium text-text-muted">Habits</h3>
            <HabitPanel />
          </div>
          <div className="flex flex-col gap-2">
            <h3 className="text-caption font-medium text-text-muted">Data</h3>
            <BackupPanel />
          </div>
        </DrawerPopup>
      </Drawer>
    </aside>
  );
}

import { CaretDownIcon, GearIcon, ListBulletsIcon } from "@phosphor-icons/react";
import { AccountPanel } from "@studio/app";
import { Button, Drawer, DrawerPopup, DrawerTitle } from "@studio/ui";
import { formatMonthYear } from "@studio/utils";
import { useState } from "react";
import { BackupPanel } from "./backup/backup-panel.tsx";
import { NOTEBOOK_APP } from "./db.ts";
import type { EntryNode } from "./entries/entry-model.ts";
import { HabitPanel } from "./habits/habit-panel.tsx";
import { MonthCalendar } from "./month-calendar.tsx";
import { WeekEntries } from "./week-sidebar.tsx";

type OpenSheet = "none" | "calendar" | "week" | "account";

/**
 * What the two sidebars hold on a wide screen, for a narrow one: the month
 * opens the calendar, and the week's entries and the settings sit behind their
 * own buttons, each in a sheet.
 */
export function MobileTopBar({
  selectedDate,
  today,
  weekStart,
  weekNodes,
  onSelectDate,
}: {
  selectedDate: Date;
  today: Date;
  weekStart: Date;
  weekNodes: EntryNode[];
  onSelectDate: (date: Date) => void;
}) {
  const [openSheet, setOpenSheet] = useState<OpenSheet>("none");

  return (
    // Sticky so Safari 26, which ignores theme-color in the browser, tints the
    // status bar from this bar's colour rather than the page background.
    <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-1 border-b border-border bg-surface px-1 max-sm:pointer-coarse:px-3 sm:px-4 lg:hidden">
      <button
        type="button"
        aria-haspopup="dialog"
        className="flex h-10 items-center gap-2 rounded-control px-2 font-display text-heading font-semibold transition-colors hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring motion-reduce:transition-none [&>svg]:size-4 [&>svg]:text-text-muted"
        onClick={() => setOpenSheet("calendar")}
      >
        {formatMonthYear(selectedDate)}
        <CaretDownIcon aria-hidden="true" />
      </button>
      <span className="flex-1" />
      <Button
        intent="ghost"
        size={weekNodes.length > 0 ? "sm" : "icon"}
        className={weekNodes.length > 0 ? "h-10 px-3" : undefined}
        aria-label={`Week entries: ${weekNodes.length}`}
        aria-haspopup="dialog"
        onClick={() => setOpenSheet("week")}
      >
        <ListBulletsIcon aria-hidden="true" />
        {weekNodes.length > 0 && (
          <span className="text-text-muted tabular-nums">{weekNodes.length}</span>
        )}
      </Button>
      <Button
        intent="ghost"
        size="icon"
        aria-label="Settings"
        aria-haspopup="dialog"
        onClick={() => setOpenSheet("account")}
      >
        <GearIcon aria-hidden="true" />
      </Button>

      <Drawer
        side="bottom"
        open={openSheet === "calendar"}
        onOpenChange={(open) => setOpenSheet(open ? "calendar" : "none")}
      >
        <DrawerPopup>
          <DrawerTitle className="sr-only">Choose a date</DrawerTitle>
          <MonthCalendar
            selectedDate={selectedDate}
            today={today}
            onSelectDate={(date) => {
              setOpenSheet("none");
              onSelectDate(date);
            }}
          />
        </DrawerPopup>
      </Drawer>
      <Drawer
        side="bottom"
        open={openSheet === "week"}
        onOpenChange={(open) => setOpenSheet(open ? "week" : "none")}
      >
        {/* The bottom padding keeps the last row clear of the touch entry toolbar. */}
        <DrawerPopup className="pb-24">
          <DrawerTitle className="sr-only">Week entries</DrawerTitle>
          <WeekEntries weekStart={weekStart} nodes={weekNodes} today={today} />
        </DrawerPopup>
      </Drawer>
      <Drawer
        side="bottom"
        open={openSheet === "account"}
        onOpenChange={(open) => setOpenSheet(open ? "account" : "none")}
      >
        <DrawerPopup>
          <DrawerTitle>Settings</DrawerTitle>
          <div className="flex flex-col gap-2">
            <h3 className="text-caption font-medium text-text-muted">Account</h3>
            <AccountPanel app={NOTEBOOK_APP} />
          </div>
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
    </header>
  );
}

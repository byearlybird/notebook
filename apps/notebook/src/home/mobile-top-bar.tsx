import { CaretDownIcon, GearIcon } from "@phosphor-icons/react";
import { Button, Drawer, DrawerPopup, DrawerTitle } from "@studio/ui";
import { formatMonthYear } from "@studio/utils";
import { useState } from "react";
import { QuietButton } from "../app/quiet-button";
import { HomeModeSwitch, HomeModeToggle } from "./home-mode-switch";
import type { HomeMode } from "./home-mode-switch";
import { MonthCalendar } from "./month-calendar";
import { openSettings } from "../settings/settings-state";
import { SettingsIcon } from "../settings/settings-icon";

export function MobileTopBar({
  selectedDate,
  today,
  mode,
  onModeChange,
  onSelectDate,
}: {
  selectedDate: Date;
  today: Date;
  mode: HomeMode;
  onModeChange: (mode: HomeMode) => void;
  onSelectDate: (date: Date) => void;
}) {
  const [calendarOpen, setCalendarOpen] = useState(false);

  return (
    <header className="flex h-[calc(var(--safe-top)+3.5rem)] shrink-0 items-center gap-1 border-b border-vellum-edge bg-bg px-2 pt-(--safe-top) lg:hidden">
      <h1 className="flex flex-1 items-center text-heading font-semibold">
        <QuietButton
          aria-haspopup="dialog"
          className="flex h-10 items-center gap-2 [&>svg]:size-4 [&>svg]:text-text-muted"
          onClick={() => setCalendarOpen(true)}
        >
          {formatMonthYear(selectedDate)}
          <CaretDownIcon aria-hidden="true" />
        </QuietButton>
      </h1>
      <HomeModeToggle mode={mode} onChange={onModeChange} className="md:hidden" />
      <HomeModeSwitch mode={mode} onChange={onModeChange} className="mr-2 max-md:hidden" />
      <Button
        intent="ghost"
        size="icon"
        aria-label="Settings"
        aria-haspopup="dialog"
        className="md:hidden"
        onClick={openSettings}
      >
        <SettingsIcon>
          <GearIcon />
        </SettingsIcon>
      </Button>

      <Drawer side="bottom" open={calendarOpen} onOpenChange={setCalendarOpen}>
        <DrawerPopup>
          <DrawerTitle className="sr-only">
            {mode === "weeks" ? "Choose a week" : "Choose a date"}
          </DrawerTitle>
          <MonthCalendar
            selectedDate={selectedDate}
            today={today}
            unit={mode === "weeks" ? "week" : "day"}
            onSelectDate={(date) => {
              setCalendarOpen(false);
              onSelectDate(date);
            }}
          />
        </DrawerPopup>
      </Drawer>
    </header>
  );
}

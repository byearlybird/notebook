import { CaretDownIcon, GearIcon } from "@phosphor-icons/react";
import { Button, Sheet, SheetPopup, SheetTitle } from "@byearlybird/ui";
import { formatMonthYear } from "@studio/utils";
import { useState } from "react";
import { QuietButton } from "../shared/quiet-button";
import { HomeModeSwitch, HomeModeToggle } from "./home-mode-switch";
import type { HomeMode } from "./home-mode-switch";
import { MonthCalendar } from "../shared/month-calendar";
import { NotebookSheetButton } from "../notebooks/notebook-switcher";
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
    // On a phone, three columns: the outer two share what is left, so the month stays centred
    // whatever the buttons on either side measure. Beside the sidebar it reads left to right.
    <header className="flex h-[calc(var(--safe-top)+3.5rem)] shrink-0 items-center gap-1 border-b border-vellum-edge bg-bg px-2 pt-(--safe-top) max-md:grid max-md:grid-cols-[1fr_auto_1fr] lg:hidden">
      <div className="flex md:hidden">
        <NotebookSheetButton />
      </div>
      <div className="flex min-w-0 justify-center md:flex-1 md:justify-start">
        <h1 className="flex items-center text-heading font-semibold">
          <QuietButton
            aria-haspopup="dialog"
            className="flex items-center gap-2 [&>svg]:size-4 [&>svg]:text-text-muted"
            onClick={() => setCalendarOpen(true)}
          >
            {formatMonthYear(selectedDate)}
            <CaretDownIcon aria-hidden="true" />
          </QuietButton>
        </h1>
      </div>
      <div className="flex items-center justify-end gap-1">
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
      </div>

      <Sheet side="bottom" open={calendarOpen} onOpenChange={setCalendarOpen}>
        <SheetPopup>
          <SheetTitle className="sr-only">
            {mode === "weeks" ? "Choose a week" : "Choose a date"}
          </SheetTitle>
          <MonthCalendar
            selectedDate={selectedDate}
            today={today}
            unit={mode === "weeks" ? "week" : "day"}
            onSelectDate={(date) => {
              setCalendarOpen(false);
              onSelectDate(date);
            }}
          />
        </SheetPopup>
      </Sheet>
    </header>
  );
}

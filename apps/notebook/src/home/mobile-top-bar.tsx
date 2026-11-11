import { CaretDownIcon, MagnifyingGlassIcon, PushPinIcon } from "@phosphor-icons/react";
import { Button, Drawer, DrawerPopup, DrawerTitle } from "@studio/ui";
import { formatMonthYear } from "@studio/utils";
import { useState } from "react";
import type { EntryNode } from "@studio/notebook-core/entries/entry-model";
import { CalendarEvents } from "../calendar/calendar-events";
import { HomeModeToggle } from "./home-mode-switch";
import type { HomeMode } from "./home-mode-switch";
import { MonthCalendar } from "./month-calendar";
import { PinnedEntries } from "./pinned-entries";
import { openSearch } from "../search/search-state";

type OpenSheet = "none" | "calendar" | "pinned";

/**
 * Home's top bar on a narrow screen, for what its sidebar holds on a wide one:
 * the month opens the calendar, and the pinned entries sit behind their own
 * button, each in a sheet; search has a button too. Unlike the other tabs'
 * bars, it draws its edge from the start: Home opens partway through the days,
 * so there's always content under it.
 */
export function MobileTopBar({
  selectedDate,
  today,
  pinnedNodes,
  mode,
  onModeChange,
  onSelectDate,
}: {
  selectedDate: Date;
  today: Date;
  pinnedNodes: EntryNode[];
  mode: HomeMode;
  onModeChange: (mode: HomeMode) => void;
  onSelectDate: (date: Date) => void;
}) {
  const [openSheet, setOpenSheet] = useState<OpenSheet>("none");
  const closeSheet = (open: boolean) => {
    if (!open) setOpenSheet("none");
  };

  return (
    <header className="flex h-[calc(var(--safe-top)+3.5rem)] shrink-0 items-center gap-1 border-b border-vellum-edge bg-bg px-2 pt-(--safe-top) lg:hidden">
      <h1 className="flex flex-1 items-center text-heading font-semibold">
        <button
          type="button"
          aria-haspopup="dialog"
          className="flex h-10 items-center gap-2 rounded-control px-2 transition-colors hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring motion-reduce:transition-none [&>svg]:size-4 [&>svg]:text-text-muted"
          onClick={() => setOpenSheet("calendar")}
        >
          {formatMonthYear(selectedDate)}
          <CaretDownIcon aria-hidden="true" />
        </button>
      </h1>
      <HomeModeToggle mode={mode} onChange={onModeChange} />
      <Button
        intent="ghost"
        size="icon"
        aria-label="Search entries"
        aria-haspopup="dialog"
        onClick={openSearch}
      >
        <MagnifyingGlassIcon aria-hidden="true" />
      </Button>
      <Button
        intent="ghost"
        size={pinnedNodes.length > 0 ? "sm" : "icon"}
        className={pinnedNodes.length > 0 ? "h-10 px-3" : undefined}
        aria-label={`Pinned: ${pinnedNodes.length}`}
        aria-haspopup="dialog"
        onClick={() => setOpenSheet("pinned")}
      >
        <PushPinIcon aria-hidden="true" />
        {pinnedNodes.length > 0 && (
          <span className="text-text-muted tabular-nums">{pinnedNodes.length}</span>
        )}
      </Button>

      <Drawer side="bottom" open={openSheet === "calendar"} onOpenChange={closeSheet}>
        <DrawerPopup>
          <DrawerTitle className="sr-only">
            {mode === "weeks" ? "Choose a week" : "Choose a date"}
          </DrawerTitle>
          <MonthCalendar
            selectedDate={selectedDate}
            today={today}
            unit={mode === "weeks" ? "week" : "day"}
            onSelectDate={(date) => {
              setOpenSheet("none");
              onSelectDate(date);
            }}
          />
          {mode === "days" ? <CalendarEvents date={selectedDate} today={today} /> : null}
        </DrawerPopup>
      </Drawer>
      <Drawer side="bottom" open={openSheet === "pinned"} onOpenChange={closeSheet}>
        {/* The bottom padding keeps the last row clear of the touch entry toolbar. */}
        <DrawerPopup className="pb-24">
          <DrawerTitle className="sr-only">Pinned</DrawerTitle>
          <PinnedEntries nodes={pinnedNodes} today={today} />
        </DrawerPopup>
      </Drawer>
    </header>
  );
}

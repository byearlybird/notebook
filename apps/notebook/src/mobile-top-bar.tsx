import { CaretDownIcon, ListBulletsIcon } from "@phosphor-icons/react";
import { Button, Drawer, DrawerPopup, DrawerTitle } from "@studio/ui";
import { formatMonthYear } from "@studio/utils";
import { useState } from "react";
import type { EntryNode } from "./entries/entry-model.ts";
import { MonthCalendar } from "./month-calendar.tsx";
import { PageTopBar } from "./page-top-bar.tsx";
import { WeekEntries } from "./week-entries.tsx";

type OpenSheet = "none" | "calendar" | "week";

/**
 * Home's top bar on a narrow screen, for what its sidebar holds on a wide one:
 * the month opens the calendar, and the week's entries sit behind their own
 * button, each in a sheet.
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
    <PageTopBar
      title={
        <button
          type="button"
          aria-haspopup="dialog"
          className="flex h-10 items-center gap-2 rounded-control px-2 transition-colors hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring motion-reduce:transition-none [&>svg]:size-4 [&>svg]:text-text-muted"
          onClick={() => setOpenSheet("calendar")}
        >
          {formatMonthYear(selectedDate)}
          <CaretDownIcon aria-hidden="true" />
        </button>
      }
      actions={
        <>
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
        </>
      }
    />
  );
}
